import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useReducer } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { IbanAddebitoCliente } from "@/components/fatturazione/IbanAddebitoCliente";
import { PreviewFattura } from "@/components/fatturazione/PreviewFattura";
import { useIbanAnagrafica } from "@/hooks/useIbanAnagrafica";
import { EditorPagamentoSection } from "@/pages/azienda/fatturazione/editor/EditorPagamentoSection";
import { buildSavePayload, editorReducer, type EditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";
import { eAddebitoSulCliente } from "@/lib/fatturazione/addebitoCliente";
import type { AnagraficaAzienda, ClienteSnapshot } from "@/types/fatturazione";
import { generateXML } from "../../../supabase/functions/_shared/generateXML";
import { documentoHtml } from "../../../supabase/functions/generate-native-pdf/documentoHtml";
import { ibanLeggibile } from "../../../supabase/functions/_shared/documentoFiscaleVista";

const IBAN_CLIENTE = "IT60X0542811101000000123456";
const IBAN_ALTRO_CLIENTE = "IT33X0542811101000000123457";
const IBAN_NOSTRO = "IT09B0538722800000035200769";
const BIC_CLIENTE = "BPMOIT22XXX";

const fake = vi.hoisted(() => ({
  update: vi.fn(),
  aggiornamentoConRiga: true,
  anagrafiche: new Map<string, { iban_cliente: string | null; bic_cliente: string | null }>(),
  company: "az",
  user: "utente",
  leggi: vi.fn(),
  successo: vi.fn(),
  errore: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => {
        let aziendaRichiesta: string;
        let idRichiesto: string;
        const query = {
          eq: (campo: string, valore: string) => {
            if (campo === "company_id") aziendaRichiesta = valore;
            if (campo === "id") idRichiesto = valore;
            return query;
          },
          maybeSingle: async () => {
            fake.leggi(aziendaRichiesta, idRichiesto);
            return { data: aziendaRichiesta === "az" ? fake.anagrafiche.get(idRichiesto) ?? null : null, error: null as null };
          },
        };
        return query;
      },
      update: (campi: Record<string, unknown>) => {
        fake.update(campi);
        const query = {
          eq: () => query,
          select: () => query,
          maybeSingle: async () => ({ data: fake.aggiornamentoConRiga ? { id: "ana-1" } : null, error: null as null }),
        };
        return query;
      },
    }),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: fake.company }, user: { id: fake.user } }),
}));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: () => ({ data: azienda }) }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({ useUpdateDocumento: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: fake.successo, error: fake.errore } }));

const azienda = {
  company_id: "az", iban_principale: IBAN_NOSTRO, bic_swift: "BAMOIT22XXX",
  nome_banca: "Banca emittente", ragione_sociale: "Fornitore sintetico",
} as AnagraficaAzienda;

beforeEach(() => {
  vi.clearAllMocks();
  fake.anagrafiche.clear();
  fake.aggiornamentoConRiga = true;
  fake.company = "az";
  fake.user = "utente";
});
afterEach(cleanup);

function clientTest() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function monta(props: Partial<Parameters<typeof IbanAddebitoCliente>[0]> = {}) {
  const onCambia = vi.fn();
  render(
    <QueryClientProvider client={clientTest()}>
      <IbanAddebitoCliente
        metodo="MP12" anagraficaId="ana-1" iban={null} bic={null} azienda={azienda}
        onCambia={onCambia} {...props}
      />
    </QueryClientProvider>,
  );
  return onCambia;
}

describe("coordinate del cliente con RiBa e RID", () => {
  it("riconosce i metodi per cui l'editor registra l'addebito sul cliente", () => {
    for (const m of ["MP12", "MP09", "MP19", "MP20", "MP21", "MP16"]) expect(eAddebitoSulCliente(m)).toBe(true);
    for (const m of ["MP05", "MP01", "MP08", null]) expect(eAddebitoSulCliente(m)).toBe(false);
  });

  it("normalizza l'IBAN scritto sulla fattura e azzera il BIC precedente", () => {
    const onCambia = monta({ bic: BIC_CLIENTE });
    fireEvent.change(screen.getByLabelText("IBAN del cliente (addebito)"), {
      target: { value: "it60 x054 2811 1010 0000 0123 456" },
    });
    expect(onCambia).toHaveBeenCalledWith({ iban: IBAN_CLIENTE, bic: "" });
  });

  it("propone l'IBAN dell'anagrafica all'apertura e lo copia solo quando richiesto", async () => {
    fake.anagrafiche.set("ana-1", { iban_cliente: IBAN_CLIENTE, bic_cliente: BIC_CLIENTE });
    const onCambia = monta();
    const bottone = await screen.findByRole("button", { name: "Usa l'IBAN del cliente dall'anagrafica" });
    expect(onCambia).not.toHaveBeenCalled();
    fireEvent.click(bottone);
    expect(onCambia).toHaveBeenCalledWith({ iban: IBAN_CLIENTE, bic: BIC_CLIENTE });
  });

  it.each(["DE89370400440532013000", "GB82WEST12345698765432"])(
    "precompila il conto SEPA estero valido %s dopo la scelta esplicita",
    async (iban) => {
      fake.anagrafiche.set("ana-1", { iban_cliente: iban, bic_cliente: "COBADEFFXXX" });
      const onCambia = monta({ metodo: "MP19", precompila: true });
      await waitFor(() => expect(onCambia).toHaveBeenCalledWith({ iban, bic: "COBADEFFXXX" }, true));
      expect(screen.queryByText("IBAN di addebito non valido.")).toBeNull();
    },
  );

  it("segnala un conto dell'azienda nel campo debitore e impedisce di ricordarlo", () => {
    monta({ iban: IBAN_NOSTRO });
    expect(screen.getByText(/conto della tua azienda/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ricorda questo IBAN sul cliente" })).toBeNull();
  });

  it("ricorda il nuovo IBAN sull'anagrafica e cancella il vecchio BIC se assente", async () => {
    fake.anagrafiche.set("ana-1", { iban_cliente: IBAN_ALTRO_CLIENTE, bic_cliente: "BCITITMMXXX" });
    monta({ iban: IBAN_CLIENTE });
    fireEvent.click(screen.getByRole("button", { name: "Ricorda questo IBAN sul cliente" }));
    await waitFor(() => expect(fake.successo).toHaveBeenCalledOnce());
    expect(fake.update).toHaveBeenCalledWith({ iban_cliente: IBAN_CLIENTE, bic_cliente: null });
  });

  it("segnala il mancato salvataggio quando la scrittura non restituisce alcuna riga", async () => {
    fake.aggiornamentoConRiga = false;
    monta({ iban: IBAN_CLIENTE });
    fireEvent.click(screen.getByRole("button", { name: "Ricorda questo IBAN sul cliente" }));
    await waitFor(() => expect(fake.errore).toHaveBeenCalledOnce());
    expect(fake.successo).not.toHaveBeenCalled();
  });

  it("non riutilizza le coordinate in cache quando cambia l'utente o l'azienda", async () => {
    fake.anagrafiche.set("ana-1", { iban_cliente: IBAN_CLIENTE, bic_cliente: BIC_CLIENTE });
    const queryClient = clientTest();
    function Lettrice() {
      const { data } = useIbanAnagrafica("ana-1");
      return <output>{data?.iban_cliente ?? "Conto non disponibile"}</output>;
    }
    const vista = () => <QueryClientProvider client={queryClient}><Lettrice /></QueryClientProvider>;
    const { rerender } = render(vista());
    await screen.findByText(IBAN_CLIENTE);
    fake.user = "altro-utente";
    rerender(vista());
    expect(screen.queryByText(IBAN_CLIENTE)).toBeNull();
    await screen.findByText(IBAN_CLIENTE);
    expect(fake.leggi).toHaveBeenCalledTimes(2);
    fake.company = "altra-azienda";
    rerender(vista());
    expect(screen.queryByText(IBAN_CLIENTE)).toBeNull();
    await waitFor(() => expect(fake.leggi).toHaveBeenCalledWith("altra-azienda", "ana-1"));
    expect(screen.getByText("Conto non disponibile")).toBeInTheDocument();
  });

  it("segnala un IBAN di addebito incompleto", () => {
    monta({ iban: "IT60X05428111010000001234" });
    expect(screen.getByText("IBAN di addebito non valido.")).toBeInTheDocument();
  });
});

const snapshot = (id: string): ClienteSnapshot => ({
  ragione_sociale: "Cliente sintetico " + id, tipo_cliente: "B2B", indirizzo_nazione: "IT",
});
const iniziale: EditorState = {
  _initialized: true, tipo: "fattura", stato: "bozza", anagrafica_id: "ana-1", cliente_snapshot: snapshot("A"),
  data_emissione: "2026-12-02", numero: "1/2026", totale_da_pagare: 122, totale_documento: 122,
  righe: [{
    id: "r1", numero_linea: 1, descrizione: "Servizio", quantita: 1, unita_misura: "pz",
    prezzo_unitario: 100, aliquota_iva: "22", imponibile: 100, imposta: 22, totale_riga: 122,
  }],
};

function montaEditor(fields: EditorState) {
  let corrente: EditorState = iniziale;
  function Editor() {
    const [state, dispatch] = useReducer(editorReducer, { ...iniziale, ...fields });
    corrente = state;
    return (
      <>
        <EditorPagamentoSection state={state} dispatch={dispatch} />
        <button onClick={() => dispatch({ type: "SET_CLIENTE", anagrafica_id: "ana-2", snapshot: snapshot("B") })}>
          Seleziona cliente B
        </button>
      </>
    );
  }
  render(<QueryClientProvider client={clientTest()}><Editor /></QueryClientProvider>);
  return () => corrente;
}

async function scegli(codice: string) {
  const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => undefined);
  try {
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Metodo di pagamento" }), { key: "Enter" });
    await act(async () => { fireEvent.click(await screen.findByRole("option", { name: new RegExp(codice) })); });
  } finally {
    scrollIntoView.mockRestore();
  }
}

function rateXml(doc: EditorState) {
  const xml = new DOMParser().parseFromString(generateXML(doc, azienda), "application/xml");
  return Array.from(xml.querySelectorAll("DettaglioPagamento")).map((det) => ({
    metodo: det.querySelector("ModalitaPagamento")?.textContent,
    importo: det.querySelector("ImportoPagamento")?.textContent,
    iban: det.querySelector("IBAN")?.textContent,
    banca: det.querySelector("IstitutoFinanziario")?.textContent,
  }));
}

describe("cambio di cliente e metodo nell'editor", () => {
  it("per una fattura da DDT non inventa il metodo o l’IBAN: aspetta la scelta esplicita", async () => {
    const leggi = montaEditor({
      metodo_pagamento_codice: undefined,
      righe: [{ ...iniziale.righe![0], origine_ddt_id: "ddt-qa" }],
    });
    expect(screen.getByText("Scegli il metodo di pagamento")).toBeInTheDocument();
    expect(screen.getByRole("button", {name: "30gg"})).toBeDisabled();
    expect(leggi().metodo_pagamento_codice).toBeUndefined();
    expect(leggi().iban_pagamento).toBeUndefined();
  });
  beforeEach(() => {
    if (!HTMLElement.prototype.scrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
        value: (): void => undefined, writable: true, configurable: true,
      });
    }
  });

  it("sostituisce le coordinate di A con quelle di B e le salva nel suo snapshot", async () => {
    fake.anagrafiche.set("ana-2", { iban_cliente: IBAN_ALTRO_CLIENTE, bic_cliente: "BCITITMMXXX" });
    const leggi = montaEditor({
      metodo_pagamento_codice: "MP12", _precompilaCoordinateAddebito: false,
      cliente_snapshot: { ...snapshot("A"), coordinate_addebito: { iban: IBAN_CLIENTE, bic: BIC_CLIENTE } },
    });
    fireEvent.click(screen.getByRole("button", { name: "Seleziona cliente B" }));
    await waitFor(() => expect(leggi().cliente_snapshot?.coordinate_addebito).toEqual({ iban: IBAN_ALTRO_CLIENTE, bic: "BCITITMMXXX" }));
    expect(buildSavePayload(leggi())).toMatchObject({
      cliente_snapshot: { coordinate_addebito: { iban: IBAN_ALTRO_CLIENTE, bic: "BCITITMMXXX" } },
    });
    expect(rateXml(leggi())[0]).toMatchObject({ metodo: "MP12", iban: undefined });
    const html = documentoHtml(leggi(), azienda);
    expect(html).toContain(ibanLeggibile(IBAN_ALTRO_CLIENTE));
    expect(html).not.toContain(ibanLeggibile(IBAN_CLIENTE));
  });

  it.each(["partita_iva", "codice_fiscale"] as const)(
    "sgancia l'anagrafica senza perdere il conto e lo toglie al cambio di %s",
    (chiave) => {
      const cliente = {
        ...snapshot("A"), [chiave]: "12345678901",
        coordinate_addebito: { iban: IBAN_CLIENTE, bic: BIC_CLIENTE },
      };
      const a = { ...iniziale, cliente_snapshot: cliente, metodo_pagamento_codice: "MP12" } as EditorState;
      const manuale = editorReducer(a, { type: "SET_CLIENTE", anagrafica_id: "", snapshot: cliente });
      expect(manuale.cliente_snapshot?.coordinate_addebito).toEqual(cliente.coordinate_addebito);
      for (const valore of ["", "98765432109"]) {
        const b = editorReducer(manuale, {
          type: "SET_CLIENTE", anagrafica_id: "", snapshot: { ...cliente, [chiave]: valore },
        });
        expect(b.cliente_snapshot?.coordinate_addebito).toBeUndefined();
        expect(documentoHtml(b, azienda)).not.toContain(ibanLeggibile(IBAN_CLIENTE));
        expect(buildSavePayload(b).cliente_snapshot).not.toHaveProperty("coordinate_addebito");
      }
    },
  );

  it.each(["B2C", "Estero"] as const)(
    "toglie il conto del precedente cliente %s senza identificativi quando cambia il nominativo",
    (tipo_cliente) => {
      const cliente: ClienteSnapshot = {
        ...snapshot("Alfa"), tipo_cliente, partita_iva: undefined, codice_fiscale: undefined,
        coordinate_addebito: { iban: IBAN_CLIENTE, bic: BIC_CLIENTE },
      };
      const stato = { ...iniziale, cliente_snapshot: cliente, metodo_pagamento_codice: "MP12" } as EditorState;
      const manuale = editorReducer(stato, { type: "SET_CLIENTE", anagrafica_id: "", snapshot: cliente });
      expect(manuale.cliente_snapshot?.coordinate_addebito).toEqual(cliente.coordinate_addebito);
      const b = editorReducer(manuale, {
        type: "SET_CLIENTE", anagrafica_id: "", snapshot: { ...cliente, ragione_sociale: "Cliente Beta" },
      });
      expect(buildSavePayload(b).cliente_snapshot).not.toHaveProperty("coordinate_addebito");
      expect(documentoHtml(b, azienda)).not.toContain(ibanLeggibile(IBAN_CLIENTE));
      expect(b.totale_da_pagare).toBe(manuale.totale_da_pagare);
      expect(b.scadenze_pagamento).toEqual(manuale.scadenze_pagamento);
      const recapito = editorReducer(manuale, {
        type: "SET_CLIENTE", anagrafica_id: "", snapshot: { ...cliente, indirizzo_via: "Via Beta 2" },
      });
      expect(recapito.cliente_snapshot?.coordinate_addebito).toEqual(cliente.coordinate_addebito);
    },
  );

  it("conserva il conto del privato quando il nominativo viene soltanto normalizzato", () => {
    const cliente: ClienteSnapshot = {
      ragione_sociale: "", tipo_cliente: "B2C", nome: "Alba", cognome: "Rossi",
      coordinate_addebito: { iban: IBAN_CLIENTE, bic: BIC_CLIENTE },
    };
    const stato = { ...iniziale, cliente_snapshot: cliente, metodo_pagamento_codice: "MP12" } as EditorState;
    const stesso = editorReducer(stato, {
      type: "SET_CLIENTE", anagrafica_id: "", snapshot: { ...cliente, nome: " ALBA ", indirizzo_via: "Via Beta 2" },
    });
    expect(stesso.cliente_snapshot?.ragione_sociale).toBe("ALBA Rossi");
    expect(stesso.cliente_snapshot?.coordinate_addebito).toEqual(cliente.coordinate_addebito);
    expect(buildSavePayload(stesso).cliente_snapshot).toHaveProperty("coordinate_addebito", cliente.coordinate_addebito);
  });

  it("apre una RiBa storica senza riscrivere il suo IBAN ambiguo e non lo esporta", async () => {
    fake.anagrafiche.set("ana-1", { iban_cliente: IBAN_CLIENTE, bic_cliente: BIC_CLIENTE });
    const leggi = montaEditor({ metodo_pagamento_codice: "MP12", iban_pagamento: IBAN_CLIENTE });
    await screen.findByRole("button", { name: "Usa l'IBAN del cliente dall'anagrafica" });
    expect(leggi().cliente_snapshot?.coordinate_addebito).toBeUndefined();
    expect(leggi().iban_pagamento).toBe(IBAN_CLIENTE);
    expect(rateXml(leggi())[0]).toMatchObject({ metodo: "MP12", iban: undefined });
    expect(documentoHtml(leggi(), azienda)).not.toContain(ibanLeggibile(IBAN_CLIENTE));
    await scegli("MP05");
    expect(rateXml(leggi())[0]).toMatchObject({ metodo: "MP05", iban: IBAN_NOSTRO });
  });

  it("converte le rate del metodo precedente e conserva la rata di un altro metodo", async () => {
    fake.anagrafiche.set("ana-1", { iban_cliente: IBAN_CLIENTE, bic_cliente: BIC_CLIENTE });
    const leggi = montaEditor({
      metodo_pagamento_codice: "MP05",
      scadenze_pagamento: [
        { numero_rata: 1, data_scadenza: "2027-01-02", importo: 80, metodo_pagamento: "MP05", pagato: false },
        { numero_rata: 2, data_scadenza: "2027-02-02", importo: 42, metodo_pagamento: "MP01", pagato: false },
      ],
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Anticipo · 1" }));
    expect(leggi().scadenze_pagamento?.[0].anticipo_xml).toBe(true);
    await scegli("MP12");
    await waitFor(() => expect(leggi().cliente_snapshot?.coordinate_addebito?.iban).toBe(IBAN_CLIENTE));
    expect(rateXml(leggi())).toEqual([
      // Con la RiBa non si trasmette nessun conto: né il nostro (il cliente non lo usa) né
      // quello di addebito, che nel tracciato non ha un posto suo.
      { metodo: "MP12", importo: "80.00", iban: undefined, banca: undefined },
      { metodo: "MP01", importo: "42.00", iban: undefined, banca: undefined },
    ]);
    const html = documentoHtml(leggi(), azienda);
    // Con la RiBa il cliente vede solo il conto addebitato: il nostro non si stampa, anche se
    // nell'XML resta il beneficiario (03/12/2026).
    expect(html).not.toContain("IBAN del beneficiario");
    expect(html).not.toContain(ibanLeggibile(IBAN_NOSTRO));
    expect(html).toContain(`IBAN di addebito <span class="fd-iban">${ibanLeggibile(IBAN_CLIENTE)}`);
    expect(html).toContain(`BIC di addebito: ${BIC_CLIENTE}`);
    expect(generateXML(leggi(), azienda)).not.toContain(IBAN_CLIENTE);
    expect(generateXML(leggi(), azienda)).not.toContain(BIC_CLIENTE);
  });

  it("il bonifico non eredita il conto dal documento RiBa e usa un proprio IBAN esplicito", () => {
    const scadenza = { numero_rata: 1, data_scadenza: "2027-01-02", importo: 122, metodo_pagamento: "MP05", pagato: false } as const;
    const doc = { ...iniziale, metodo_pagamento_codice: "MP12", iban_pagamento: IBAN_NOSTRO } as EditorState;
    expect(rateXml({ ...doc, scadenze_pagamento: [scadenza] })[0].iban).toBeUndefined();
    expect(rateXml({ ...doc, scadenze_pagamento: [{ ...scadenza, iban: IBAN_ALTRO_CLIENTE }] })[0].iban).toBe(IBAN_ALTRO_CLIENTE);
  });

  it("l'anteprima di una RiBa emessa non mostra il nostro IBAN, solo quello del cliente", () => {
    const documento: EditorState = {
      ...iniziale,
      metodo_pagamento_codice: "MP12",
      iban_pagamento: IBAN_NOSTRO,
      intestatario_conto: "Impresa Vulcano S.r.l.",
      nome_banca: "Banca emittente",
      cliente_snapshot: { ...snapshot("A"), coordinate_addebito: { iban: IBAN_CLIENTE, bic: BIC_CLIENTE } },
    };
    render(<PreviewFattura documento={documento} azienda={azienda} />);
    expect(screen.queryByText(/IBAN del beneficiario/)).toBeNull();
    expect(screen.queryByText(/Intestatario:/)).toBeNull();
    expect(screen.queryByText(/Banca:/)).toBeNull();
    expect(screen.getByText(/IBAN di addebito/)).toHaveTextContent(ibanLeggibile(IBAN_CLIENTE));
  });

  it("l'anteprima RiBa importata mostra l'IBAN letto dall'XML come beneficiario", () => {
    const documento: EditorState = { ...iniziale, origine: "importata", metodo_pagamento_codice: "MP12", iban_pagamento: IBAN_ALTRO_CLIENTE };
    render(<PreviewFattura documento={documento} azienda={azienda} />);
    expect(screen.getByText(/IBAN del beneficiario/)).toHaveTextContent(ibanLeggibile(IBAN_ALTRO_CLIENTE));
    expect(screen.queryByText(/IBAN di addebito/)).toBeNull();
  });
});
