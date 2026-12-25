import { changeFormControl } from "@/test/helpers/changeFormControl";
import "@testing-library/jest-dom/vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const m = vi.hoisted(() => ({
  save: vi.fn(),
  edit: true,
  refetch: vi.fn(),
  data: [] as unknown[],
  applicaATutti: vi.fn(),
  condizioni: [] as { nome: string; predefinito: boolean }[],
  elenca: vi.fn(),
  leggiVero: vi.fn(),
}));
vi.mock("@/lib/modelliPdf/documentiVeri", () => ({ elencaDocumentiVeri: m.elenca, leggiDocumentoVero: m.leggiVero }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "azienda-a", name: "Azienda A" } }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ isAdmin: false, canEditSettingsOrders: m.edit, canViewCondizioni: true }),
}));
vi.mock("@/hooks/useDocumentPdfTemplates", () => ({
  useDocumentPdfTemplates: () => ({
    data: m.data,
    isLoading: false,
    error: null as Error | null,
    save: m.save,
    applicaATutti: m.applicaATutti,
    refetch: m.refetch,
  }),
}));
vi.mock("@/components/shared/PdfBlobLivePreviewPanel", () => ({
  PdfBlobLivePreviewPanel: ({ depsKey }: { depsKey: string }) => (
    <div data-testid="anteprima">{depsKey}</div>
  ),
}));
vi.mock("@/lib/condizioni/perDocumento", () => ({ leggiModelliPerDocumento: async () => m.condizioni }));
vi.mock("@/lib/modelliPdf/anteprima", () => ({ anteprimaModello: vi.fn() }));
import SettingsModelliPdf from "@/pages/azienda/settings/SettingsModelliPdf";
beforeEach(() => {
  m.edit = true;
  m.data = [];
  m.condizioni = [];
  m.elenca.mockReset().mockResolvedValue([{ id: "d1", nome: "ODA-9 · Fornitore Vero" }, { id: "d2", nome: "ODA-8 · Altro" }]);
  m.leggiVero.mockReset().mockResolvedValue({ genere: "operativo", documento: {} });
  m.applicaATutti.mockReset().mockResolvedValue({ aggiornati: ["richiesta"], falliti: [] });
  m.refetch.mockReset().mockResolvedValue({ isError: false });
  m.save.mockReset().mockImplementation(async (tipo, config) => ({
    document_type: tipo,
    config,
    updated_at: "2026-11-06T12:00:00Z",
  }));
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function pagina(indirizzo = "/") {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[indirizzo]}>
        <Routes>
          <Route path="/azienda/impostazioni/contratti-e-condizioni" element={<p>Archivio dei testi</p>} />
          <Route path="*" element={<SettingsModelliPdf />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
function open(indirizzo?: string) {
  return render(pagina(indirizzo));
}
function vaiAllaScheda(nome: string) {
  fireEvent.mouseDown(screen.getByRole("tab", { name: nome }), { button: 0 });
}
describe("Pagina modelli PDF", () => {
  it("mostra la libreria e cambia davvero modello e anteprima", () => {
    open();
    expect(
      screen.getByRole("region", { name: "Libreria modelli PDF" }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ordini d’acquisto" })).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Rapportino giornaliero Standard/ }),
    );
    expect(screen.getByRole("heading", { name: "Rapportino giornaliero" })).toBeInTheDocument();
    expect(screen.getByTestId("anteprima")).toHaveTextContent("rapportino");
    expect(screen.queryByLabelText("Spazio per l’accettazione")).toBeNull();
  });
  it("salva solo il modello scelto, e il ripristino è una bozza prima del salvataggio", async () => {
    open();
    changeFormControl(screen.getByLabelText("Titolo nel PDF"), {
      target: { value: "ORDINE PERSONALIZZATO" },
    });
    expect(screen.getByTestId("anteprima")).toHaveTextContent(
      "ORDINE PERSONALIZZATO",
    );
    fireEvent.click(screen.getByRole("button", { name: "Salva modello" }));
    await waitFor(() =>
      expect(m.save).toHaveBeenCalledWith(
        "materiali",
        expect.objectContaining({ titolo: "ORDINE PERSONALIZZATO" }),
        null,
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Salva modello" }),
      ).toBeDisabled(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Ripristina standard" }),
    );
    expect(screen.getByLabelText("Titolo nel PDF")).toHaveValue("");
    expect(m.save).toHaveBeenCalledTimes(1);
  });
  it("un errore conserva le modifiche e consente di riprovare", async () => {
    m.save.mockRejectedValueOnce(
      new Error("Modello aggiornato da un altro terminale"),
    );
    open();
    changeFormControl(screen.getByLabelText("Titolo nel PDF"), {
      target: { value: "Da conservare" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salva modello" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "altro terminale",
    );
    expect(screen.getByLabelText("Titolo nel PDF")).toHaveValue(
      "Da conservare",
    );
    expect(screen.getByRole("button", { name: "Salva modello" })).toBeEnabled();
  });
  it("cambiare modello con una bozza richiede una scelta e non scarta il testo se si annulla", () => {
    open();
    vi.mocked(window.confirm).mockReturnValue(false);
    changeFormControl(screen.getByLabelText("Titolo nel PDF"), {
      target: { value: "Bozza" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Richieste d’offerta Standard/ }),
    );
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Titolo nel PDF")).toHaveValue("Bozza");
  });
  it("chi può consultare non può salvare né cambiare i campi", () => {
    m.edit = false;
    open();
    expect(screen.getByLabelText("Titolo nel PDF")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Salva modello" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Ripristina standard" }),
    ).toBeDisabled();
  });
});

it("non invia due salvataggi mentre il primo è in corso", async () => {
  let done!: (v: unknown) => void;
  m.save.mockImplementation(
    () =>
      new Promise((r) => {
        done = r;
      }),
  );
  open();
  changeFormControl(screen.getByLabelText("Titolo nel PDF"), {
    target: { value: "Prova" },
  });
  const button = screen.getByRole("button", { name: "Salva modello" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(m.save).toHaveBeenCalledTimes(1);
  done({ config: { titolo: "Prova" }, updated_at: "nuova" });
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Salva modello" }),
    ).toBeDisabled(),
  );
});

it("applica uno stile senza cancellare i testi e salva le nuove opzioni", async () => {
  open();
  vaiAllaScheda("Testi e condizioni");
  changeFormControl(screen.getByLabelText("Testo introduttivo"), {
    target: { value: "Messaggio aziendale da conservare" },
  });
  vaiAllaScheda("Aspetto e logo");
  fireEvent.click(
    screen.getByRole("button", { name: "Classico" }),
  );
  expect(screen.getByLabelText("Margini laterali")).toHaveValue("18");
  vaiAllaScheda("Testi e condizioni");
  expect(screen.getByLabelText("Testo introduttivo")).toHaveValue(
    "Messaggio aziendale da conservare",
  );
  vaiAllaScheda("Firma e piè di pagina");
  changeFormControl(screen.getByLabelText("Nota su ogni pagina"), {
    target: { value: "Ufficio acquisti" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Salva modello" }));
  await waitFor(() =>
    expect(m.save).toHaveBeenCalledWith(
      "materiali",
      expect.objectContaining({
        margine: 18,
        dimensioneTesto: 10,
        carattere: "times",
        notaPagina: "Ufficio acquisti",
        introduzione: "Messaggio aziendale da conservare",
      }),
      null,
    ),
  );
});

it("depenna una clausola, ne riscrive un'altra e toglie il riquadro da compilare", async () => {
  open();
  vaiAllaScheda("Testi e condizioni");
  expect(screen.getByLabelText("Conferma di data e prezzi")).toBeChecked();
  fireEvent.click(screen.getByLabelText("Conferma di data e prezzi"));
  expect(
    screen.queryByLabelText("Testo della clausola Conferma di data e prezzi"),
  ).toBeNull();
  changeFormControl(
    screen.getByLabelText("Testo della clausola Riferimento su DDT e fattura"),
    { target: { value: "Riportate «Ordine {riferimento}» su DDT e fattura." } },
  );
  fireEvent.click(
    screen.getByLabelText("Riquadro «Da indicare nella vostra conferma»"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Salva modello" }));
  await waitFor(() =>
    expect(m.save).toHaveBeenCalledWith(
      "materiali",
      expect.objectContaining({
        mostraDaIndicare: false,
        clausole: {
          conferma: { attiva: false },
          riferimento: {
            testo: "Riportate «Ordine {riferimento}» su DDT e fattura.",
          },
        },
      }),
      null,
    ),
  );
});

it("i rapportini non hanno clausole, le richieste parlano di offerta", () => {
  open();
  fireEvent.click(
    screen.getByRole("button", { name: /Richieste d’offerta Standard/ }),
  );
  vaiAllaScheda("Testi e condizioni");
  expect(
    screen.getByLabelText("Riquadro «Da indicare nella vostra offerta»"),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Come rispondere")).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: /Rapportino giornaliero Standard/ }),
  );
  vaiAllaScheda("Testi e condizioni");
  expect(screen.queryByLabelText("Come rispondere")).toBeNull();
  expect(screen.queryByText("Condizioni stampate sul documento")).toBeNull();
});

it("copia solo l'impaginazione e consente di scartare la bozza dopo aver visto il PDF", () => {
  m.data = [{
    document_type: "richiesta", updated_at: "2026-11-06T12:00:00Z",
    config: { scalaLogo: 175, allineamentoLogo: "right", margine: 18, titolo: "Titolo fornitore", introduzione: "Testo del modello sorgente" },
  }];
  open();
  changeFormControl(screen.getByLabelText("Titolo nel PDF"), { target: { value: "Titolo della bozza" } });
  changeFormControl(screen.getByLabelText("Copia l’impaginazione da"), { target: { value: "richiesta" } });
  expect(screen.getByLabelText("Dimensione del logo in percentuale")).toHaveValue(175);
  expect(screen.getByRole("radio", { name: "Destra" })).toBeChecked();
  expect(screen.getByLabelText("Titolo nel PDF")).toHaveValue("Titolo della bozza");
  fireEvent.click(screen.getByRole("button", { name: "Anteprima" }));
  expect(screen.getByTestId("anteprima")).toHaveTextContent('"scalaLogo":175');
  expect(screen.getByTestId("anteprima")).not.toHaveTextContent("Testo del modello sorgente");
  fireEvent.click(screen.getByRole("button", { name: "Modifica" }));
  expect(screen.getByLabelText("Titolo nel PDF")).toHaveValue("Titolo della bozza");
  fireEvent.click(screen.getByRole("button", { name: "Annulla modifiche" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarta modifiche" }));
  expect(screen.getByLabelText("Titolo nel PDF")).toHaveValue("");
  expect(screen.getByLabelText("Dimensione del logo in percentuale")).toHaveValue(100);
  expect(screen.getByRole("radio", { name: "Sinistra" })).toBeChecked();
  expect(m.save).not.toHaveBeenCalled();
});

it("salva l'allineamento scelto insieme al modello e lo mantiene nell'anteprima", async () => {
  open();
  fireEvent.click(screen.getByRole("radio", { name: "Centro" }));
  expect(screen.getByTestId("anteprima")).toHaveTextContent('"allineamentoLogo":"center"');
  fireEvent.click(screen.getByRole("button", { name: "Salva modello" }));
  await waitFor(() => expect(m.save).toHaveBeenCalledWith("materiali", expect.objectContaining({ allineamentoLogo: "center" }), null));
});

it("dopo il salvataggio si resta sulla scheda in cui si stava lavorando, anche quando torna la versione del server", async () => {
  const vista = open();
  vaiAllaScheda("Testi e condizioni");
  changeFormControl(screen.getByLabelText("Testo introduttivo"), { target: { value: "Buongiorno" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva modello" }));
  await waitFor(() => expect(m.save).toHaveBeenCalledOnce());
  m.data = [{ document_type: "materiali", updated_at: "2026-11-06T12:00:00Z", config: m.save.mock.calls[0][1] }];
  vista.rerender(pagina());
  expect(await screen.findByLabelText("Testo introduttivo")).toHaveValue("Buongiorno");
  expect(screen.getByRole("tab", { name: "Testi e condizioni" })).toHaveAttribute("aria-selected", "true");
});

it("la versione nuova di un collega entra se non c'è una bozza, e non tocca la bozza se c'è", () => {
  const versione = (updated_at: string, titolo: string) => [{ document_type: "materiali", updated_at, config: { titolo } }];
  m.data = versione("v1", "Primo");
  const vista = open();
  m.data = versione("v2", "Secondo");
  vista.rerender(pagina());
  expect(screen.getByLabelText("Titolo nel PDF")).toHaveValue("Secondo");
  changeFormControl(screen.getByLabelText("Titolo nel PDF"), { target: { value: "Bozza mia" } });
  m.data = versione("v3", "Terzo");
  vista.rerender(pagina());
  expect(screen.getByLabelText("Titolo nel PDF")).toHaveValue("Bozza mia");
  fireEvent.click(screen.getByRole("button", { name: "Salva modello" }));
  // Parte con la versione letta (v2): il server la rifiuta, e il lavoro del collega non si perde.
  expect(m.save).toHaveBeenCalledWith("materiali", expect.objectContaining({ titolo: "Bozza mia" }), "v2");
});

it("applica l'aspetto a tutti solo dopo la conferma, e nomina i documenti rimasti indietro", async () => {
  m.applicaATutti.mockResolvedValue({ aggiornati: ["richiesta"], falliti: ["servizi"] });
  open();
  fireEvent.click(screen.getByRole("button", { name: "Classico" }));
  fireEvent.click(screen.getByRole("button", { name: "Usa questo aspetto su tutti i documenti" }));
  expect(m.applicaATutti).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Applica a tutti" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Aspetto non applicato a: Servizi e lavori");
  expect(m.save).toHaveBeenCalledOnce(); // la bozza aperta si salva per prima
  expect(m.applicaATutti).toHaveBeenCalledWith("materiali", expect.objectContaining({ carattere: "times", margine: 18 }));
});

it("se il documento aperto non si salva, gli altri non si toccano", async () => {
  m.save.mockRejectedValueOnce(new Error("Rete assente"));
  open();
  fireEvent.click(screen.getByRole("button", { name: "Classico" }));
  fireEvent.click(screen.getByRole("button", { name: "Usa questo aspetto su tutti i documenti" }));
  fireEvent.click(screen.getByRole("button", { name: "Applica a tutti" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Rete assente");
  expect(m.applicaATutti).not.toHaveBeenCalled();
});

it("dice che un colore troppo chiaro non esce nel PDF", () => {
  open();
  expect(screen.queryByText(/Troppo chiaro/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Colore principale"), { target: { value: "#ffee00" } });
  expect(screen.getByText(/Troppo chiaro/)).toBeInTheDocument();
});

it("le condizioni proprie spengono le clausole che sostituiscono", () => {
  open();
  vaiAllaScheda("Testi e condizioni");
  changeFormControl(screen.getByLabelText("Condizioni predefinite (sostituiscono le clausole)"), { target: { value: "Le mie condizioni" } });
  expect(screen.getByText(/Ora non si stampano/)).toBeInTheDocument();
  expect(screen.getByLabelText("Conferma di data e prezzi")).toBeDisabled();
});

it("dice quali condizioni d'acquisto si aggiungono in coda", async () => {
  m.condizioni = [{ nome: "Condizioni 2026", predefinito: true }];
  open();
  vaiAllaScheda("Testi e condizioni");
  expect(await screen.findByText(/condizioni d’acquisto «Condizioni 2026»/)).toBeInTheDocument();
});

it("il rendiconto d'appalto non mostra un riquadro di clausole vuoto", () => {
  open("/?modello=rendiconto_appalto");
  vaiAllaScheda("Testi e condizioni");
  expect(screen.queryByText("Condizioni stampate sul documento", { selector: "h3" })).toBeNull();
  expect(screen.getByLabelText("Condizioni stampate sul documento")).toBeInTheDocument();
});

it("il vecchio indirizzo dei contratti porta alla pagina dove i testi si scrivono", () => {
  open("/?modello=contratti");
  expect(screen.getByText("Archivio dei testi")).toBeInTheDocument();
});

it("l'esempio senza prezzi e su più pagine rigenera l'anteprima", () => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Senza prezzi" }));
  expect(screen.getByTestId("anteprima")).toHaveTextContent("senza_prezzi");
  fireEvent.click(screen.getByRole("button", { name: "Più pagine" }));
  expect(screen.getByTestId("anteprima")).toHaveTextContent("lungo");
});
describe("Un tuo documento", () => {
  it("prova la bozza su un documento vero, letto solo quando lo si chiede", async () => {
    open();
    expect(m.elenca).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Un tuo documento" }));
    await waitFor(() => expect(m.leggiVero).toHaveBeenCalledWith(expect.objectContaining({ id: "azienda-a" }), "materiali", "d1", "giorno"));
    await waitFor(() => expect(screen.getByTestId("anteprima")).toHaveTextContent("d1"));
    changeFormControl(screen.getByLabelText("Scegli il documento"), { target: { value: "d2" } });
    await waitFor(() => expect(screen.getByTestId("anteprima")).toHaveTextContent("d2"));
    // La bozza cambia l'anteprima senza rileggere il documento, e niente si salva.
    changeFormControl(screen.getByLabelText("Titolo nel PDF"), { target: { value: "PROVA" } });
    expect(screen.getByTestId("anteprima")).toHaveTextContent("PROVA");
    expect(m.leggiVero).toHaveBeenCalledTimes(2);
    expect(m.save).not.toHaveBeenCalled();
  });
  it("senza documenti lo dice, e se la lettura fallisce si può riprovare", async () => {
    m.elenca.mockResolvedValue([]);
    const { unmount } = open();
    fireEvent.click(screen.getByRole("button", { name: "Un tuo documento" }));
    expect(await screen.findByText("Non ci sono ancora documenti di questo tipo da mostrare.")).toBeInTheDocument();
    unmount();
    m.elenca.mockResolvedValue([{ id: "d1", nome: "ODA-9" }]);
    m.leggiVero.mockRejectedValueOnce(new Error("Documento non disponibile. Scegline un altro."));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Un tuo documento" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Documento non disponibile");
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByTestId("anteprima")).toHaveTextContent("d1");
  });
});
