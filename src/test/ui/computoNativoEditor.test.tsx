import {progressioneIniziale} from "@/lib/preventivi/progressioneVoce";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, fireEvent, render as renderRtl, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ComputoNativoEditor from "@/components/computo/ComputoNativoEditor";
import { bozzaVuota, leggiBozzaComputo, voceVuota } from "@/lib/computo/editorNativo";
import { intestazioneDocumentoComputo } from "@/lib/computo/documentoComputo";
import { modelloComputoSchema } from "@/lib/computo/modelloComputo";

// Il passo Dati cerca i contatti del CRM dell'azienda: qui basta un'azienda qualsiasi.
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-test" }));
const render = (ui: ReactElement) => renderRtl(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const esporta = vi.fn().mockResolvedValue(undefined);
const genera = vi.fn().mockResolvedValue(new Blob(["%PDF-test"], { type: "application/pdf" }));
vi.mock("@/lib/computo/esportaComputo", () => ({
  esportaComputoPdf: (...args: unknown[]) => esporta(...args),
  generaDocumentoComputo: (...args: unknown[]) => genera(...args),
}));
beforeEach(() => { localStorage.clear(); esporta.mockClear(); genera.mockClear(); HTMLElement.prototype.scrollIntoView = vi.fn(); });
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
const scegliFormato = async (name: string) => {
  fireEvent.click(await screen.findByRole("radio", { name: new RegExp(`^${name}`) }));
};

it("precompila solo i nuovi computi e conserva i dati delle bozze salvate", () => {
  const vista = render(<ComputoNativoEditor storageKey="nuova-da-crm" datiIniziali={{ committente: "Cliente da CRM", clienteId: "crm-1" }} />);
  expect(screen.getByRole("textbox", { name: /^Nome e cognome$/ })).toHaveValue("Cliente da CRM");
  vista.unmount();
  localStorage.setItem("gia-salvata", JSON.stringify({ ...bozzaVuota(), committente: "Nome già corretto", clienteId: "crm-originale" }));
  render(<ComputoNativoEditor storageKey="gia-salvata" datiIniziali={{ committente: "Nome da non sovrascrivere", clienteId: "crm-altro" }} />);
  expect(screen.getByRole("textbox", { name: /^Nome e cognome$/ })).toHaveValue("Nome già corretto");
});

describe("editor computo integrato", () => {
  it("non presenta importi definitivi in testata quando lo sconto è invalido", () => {
    const key = "sconto-invalido-testata";
    localStorage.setItem(key, JSON.stringify({ ...bozzaVuota(), ivaModalita: "applicata", ivaAliquota: "10",
      voci: [{ ...voceVuota(), descrizione: "Bagno demo", quantita: "1", prezzo: "6890" }],
      sconto: { tipo: "importo", valore: "10000", descrizione: "" } }));
    render(<ComputoNativoEditor initialFase={3} storageKey={key} />);
    // Nel passo Economia i totali stanno solo nel conto; negli altri passi tornano in testata.
    expect(screen.queryByLabelText("Importi del documento")).not.toBeInTheDocument();
    const riepilogo = within(screen.getByRole("region", { name: "Importi del preventivo" }));
    expect(riepilogo.getAllByText("—")).toHaveLength(3);
    expect(riepilogo.getByRole("status")).toHaveTextContent("Lo sconto supera");
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeDisabled();
    cleanup(); render(<ComputoNativoEditor initialFase={2} storageKey={key} />);
    const testata = within(screen.getByLabelText("Importi del documento"));
    expect(testata.getAllByText("—")).toHaveLength(3);
    expect(testata.queryByText("7.579,00 €")).not.toBeInTheDocument();
  });
  it("apre i dettagli sotto la riga e inserisce la nuova voce nella tabella", async () => {
    const key = "ui-computo-inline";
    localStorage.setItem(key, JSON.stringify({ ...bozzaVuota(), voci: [{ ...voceVuota(), descrizione: "Riga iniziale", capitolo: "Finiture", quantita: "2", prezzo: "10" }] }));
    render(<ComputoNativoEditor initialFase={2} storageKey={key} />);
    fireEvent.click(screen.getByRole("button", { name: "Apri voce 1" }));
    const editor = screen.getByRole("group", { name: "Modifica lavorazione nella riga" });
    expect(editor.closest("tr")?.previousElementSibling).toHaveTextContent("Riga iniziale");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    change("Prezzo unitario", "15");
    fireEvent.click(screen.getByRole("button", { name: "Chiudi dettagli" }));
    expect(screen.queryByRole("group", { name: "Modifica lavorazione nella riga" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Importi del documento")).toHaveTextContent("30,00 €");
    fireEvent.click(screen.getByRole("button", { name: "Voce libera" }));
    change("Descrizione voce 2", "Nuova riga senza prezzo");
    expect(screen.getByLabelText("Descrizione voce 2")).toHaveFocus();
    expect(screen.getByLabelText("Prezzo voce 2")).toHaveValue("");
    await waitFor(() => expect(leggiBozzaComputo(localStorage.getItem(key)!).voci).toHaveLength(2));
    expect(leggiBozzaComputo(localStorage.getItem(key)!).voci[0].prezzo).toBe("15");
  });
  it("rimuove l’avviso di lavorazione mancante anche ripristinando la voce con Annulla", async () => {
    const key = "ui-undo-opzionale";
    localStorage.setItem(key, JSON.stringify({ ...bozzaVuota(), voci: [{ ...voceVuota(), descrizione: "Posa demo", quantita: "36", prezzo: "20" }] }));
    render(<ComputoNativoEditor initialFase={2} storageKey={key} />);
    fireEvent.click(screen.getByRole("button", { name: "Apri voce 1" }));
    fireEvent.click(screen.getByRole("switch", { name: "Opzionale (fuori dal totale)" }));
    fireEvent.click(screen.getByRole("button", { name: "Scarica preventivo" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Aggiungi almeno una lavorazione."));
    expect(esporta).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Annulla ultima modifica" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Importi del documento")).toHaveTextContent("720,00 €");
    await waitFor(() => expect(leggiBozzaComputo(localStorage.getItem(key)!).voci[0].opzionale).toBeFalsy());
    fireEvent.click(screen.getByRole("button", { name: "Scarica preventivo" }));
    await waitFor(() => expect(esporta).toHaveBeenCalledOnce());
    expect(esporta.mock.calls[0][0][0].importo_computo).toBe(720);
  });
  it("avvisa che gli allegati originali possono contenere prezzi nella versione senza prezzi", async () => {
    localStorage.setItem("ui-privacy-allegati", JSON.stringify({ ...bozzaVuota(), allegati: [{ id: crypto.randomUUID(), nome: "foto.jpg", tipo: "foto", mime: "image/jpeg", dimensione: 10, includi: true }] }));
    render(<ComputoNativoEditor initialFase={4} storageKey="ui-privacy-allegati" />);
    await scegliFormato("Computo senza prezzi");
    expect(screen.getByRole("note")).toHaveTextContent("inclusi eventuali prezzi o dati personali");
  });
  it("salva il trattamento IVA e blocca un'aliquota non valida prima del download", async () => {
    localStorage.setItem("ui-iva", JSON.stringify({ ...bozzaVuota(), voci: [{ ...voceVuota(), descrizione: "Scavo", quantita: "2", prezzo: "133" }] }));
    render(<ComputoNativoEditor initialFase={3} storageKey="ui-iva" />);
    expect(screen.getByRole("region", { name: "Sconto e IVA" })).toBeVisible();
    fireEvent.click(screen.getByRole("combobox", { name: "Trattamento IVA" }));
    fireEvent.click(await screen.findByRole("option", { name: "Applica IVA" }));
    expect(within(screen.getByRole("region", { name: "Importi del preventivo" })).getByText("324,52 €")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: "Aliquota IVA" }));
    fireEvent.click(await screen.findByRole("option", { name: "Personalizzata" }));
    fireEvent.change(screen.getByLabelText("Aliquota IVA personalizzata"), { target: { value: "101" } });
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Aliquota IVA personalizzata"), { target: { value: "10" } });
    expect(screen.getByLabelText("Aliquota IVA personalizzata")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Aliquota IVA personalizzata"), { target: { value: "10,5" } });
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeEnabled();
    await waitFor(() => expect(leggiBozzaComputo(localStorage.getItem("ui-iva")!).ivaAliquota).toBe("10,5"));
    fireEvent.click(screen.getByRole("button", { name: "Scarica preventivo" }));
    await waitFor(() => expect(esporta).toHaveBeenCalled());
    expect(esporta.mock.calls[0][1]).toMatchObject({ ivaModalita: "applicata", ivaAliquota: "10,5" });
  });
  it("blocca il documento se i capitoli esclusi lasciano uno sconto fisso senza capienza", () => {
    const key = "sconto-sui-capitoli-inclusi";
    localStorage.setItem(key, JSON.stringify({
      ...bozzaVuota(), titolo: "Offerta", capitoliEsclusiPdf: ["Esterno"],
      sconto: { tipo: "importo", valore: "75", descrizione: "" },
      voci: [
        { ...voceVuota(), capitolo: "Interno", descrizione: "Finiture", quantita: "1", prezzo: "50" },
        { ...voceVuota(), capitolo: "Esterno", descrizione: "Facciata", quantita: "1", prezzo: "100" },
      ],
    }));
    render(<ComputoNativoEditor initialFase={4} storageKey={key} />);
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeDisabled();
    expect(screen.getByText(/sconto supera il totale/i)).toBeInTheDocument();
  });
  it("consente di vedere una bozza incompleta senza sbloccare il PDF definitivo", async () => {
    localStorage.setItem("ui-parziale", JSON.stringify({ ...bozzaVuota(), voci: [{ ...voceVuota(), descrizione: "Voce da verificare" }] }));
    const { unmount } = render(<ComputoNativoEditor initialFase={4} storageKey="ui-parziale" />);
    const definitivo = screen.getByRole("button", { name: "Scarica preventivo" });
    expect(definitivo).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Anteprima" }));
    expect(await screen.findByRole("heading", { name: "Anteprima bozza parziale" })).toBeInTheDocument();
    expect(genera.mock.calls[0][1].parziale).toContain("BOZZA PARZIALE");
    expect(definitivo).toBeDisabled(); expect(esporta).not.toHaveBeenCalled();
    unmount();
  });
  it("permette di scegliere la versione e nascondere gli unitari senza cambiare i prezzi delle voci", async () => {
    const b = { ...bozzaVuota(), voci: [{ ...voceVuota(), descrizione: "Posa", quantita: "12", prezzo: "20" }] };
    localStorage.setItem("ui-varianti", JSON.stringify(b));
    render(<ComputoNativoEditor initialFase={4} storageKey="ui-varianti" />);
    await scegliFormato("Riepilogo per capitoli");
    expect(screen.getByRole("switch", { name: "Dettaglio delle misure" })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: "Prezzi unitari" })).toBeDisabled();
    await scegliFormato("Computo dettagliato con prezzi e misure");
    expect(screen.getByRole("switch", { name: "Dettaglio delle misure" })).toBeChecked();
    fireEvent.click(screen.getByRole("switch", { name: "Prezzi unitari" }));
    fireEvent.click(within(screen.getByRole("navigation", { name: "Navigazione fasi" })).getByRole("button", { name: "Scarica PDF" }));
    await waitFor(() => expect(esporta).toHaveBeenCalled());
    expect(esporta.mock.calls[0][1]).toMatchObject({ mostraPrezziUnitari: false, mostraImporti: true });
    expect(esporta.mock.calls[0][0][0].prezzo_unitario_computo).toBe(20);
  });
  it("ripristina una copia e conserva il documento attuale se il file è corrotto", async () => {
    render(<ComputoNativoEditor initialFase={2} storageKey="ui-import" />);
    const nuova = { ...bozzaVuota(), voci: [{ ...voceVuota(), descrizione: "Voce ripristinata", quantita: "4", prezzo: "12" }] };
    fireEvent.change(screen.getByLabelText("File bozza computo"), { target: { files: [{ size: 100, text: async () => JSON.stringify(nuova) }] } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Apri voce 1" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Apri voce 1" }));
    expect(screen.getByLabelText("Descrizione della lavorazione")).toHaveValue("Voce ripristinata");
    fireEvent.change(screen.getByLabelText("File bozza computo"), { target: { files: [{ size: 3, text: async () => "no!" }] } });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("non è stato modificato"));
    expect(screen.getByLabelText("Descrizione della lavorazione")).toHaveValue("Voce ripristinata");
  });
  it("i controlli del documento aprono la lavorazione da completare", () => {
    const prima = { ...voceVuota(), descrizione: "Prima completa", quantita: "1", prezzo: "20" };
    const seconda = { ...voceVuota(), descrizione: "Seconda da completare" };
    localStorage.setItem("ui-controlli", JSON.stringify({ ...bozzaVuota(), voci: [prima, seconda] }));
    render(<ComputoNativoEditor initialFase={4} storageKey="ui-controlli" />);
    expect(within(screen.getByRole("navigation", { name: "Navigazione fasi" })).getByRole("button", { name: "Scarica PDF" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Completa lavorazione 2" }));
    expect(screen.getByLabelText("Descrizione della lavorazione")).toHaveValue("Seconda da completare");
    change("Quantità", "2"); change("Prezzo unitario", "15");
    fireEvent.click(screen.getByRole("button", { name: "Avanti" })); fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    expect(screen.queryByRole("region", { name: "Controlli prima del PDF" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Navigazione fasi" })).getByRole("button", { name: "Scarica PDF" })).toBeEnabled();
  });
  it("passa fra le cinque fasi conservando dati e computo e salva le varianti PDF", async () => {
    const media = vi.spyOn(window, "matchMedia").mockImplementation(query => ({ matches: true, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn() }));
    render(<ComputoNativoEditor storageKey="ui-fasi" />);
    change("Nome e cognome", "Cliente di prova");
    fireEvent.click(screen.getByRole("button", { name: "Vai al computo" }));
    expect(screen.getByRole("heading", { name: "Lavorazioni" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Progetto" }));
    expect(screen.getByRole("region", { name: "Progetto e allegati" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi lavorazione" }));
    change("Descrizione voce 1", "Intonaco"); change("Quantità voce 1", "10"); change("Prezzo voce 1", "12");
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    fireEvent.click(screen.getByText("Riepilogo per capitolo", { selector: "summary" }));
    expect(screen.getByRole("region", { name: "Riepilogo per capitolo" })).toHaveTextContent("120,00");
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    await scegliFormato("Computo senza prezzi");
    fireEvent.click(screen.getByRole("switch", { name: "Dati del cliente" }));
    await waitFor(() => expect(leggiBozzaComputo(localStorage.getItem("ui-fasi")!).formatoPdf).toBe("senza-prezzi"));
    expect(leggiBozzaComputo(localStorage.getItem("ui-fasi")!).mostraDatiCliente).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Indietro" })); fireEvent.click(screen.getByRole("button", { name: "Indietro" }));
    expect(screen.getByLabelText("Descrizione voce 1")).toHaveValue("Intonaco");
    expect(screen.queryByRole("complementary", { name: "Anteprima del preventivo" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Anteprima" }));
    expect(screen.getByRole("complementary", { name: "Anteprima del preventivo" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Indice dei capitoli" })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Capitolo da visualizzare" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Anteprima" }));
    expect(screen.queryByRole("complementary", { name: "Anteprima del preventivo" })).not.toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Indice dei capitoli" })).toBeInTheDocument();
    expect(screen.getByLabelText("Descrizione voce 1")).toHaveValue("Intonaco");
    media.mockRestore();
  });
  it("mantiene accessibili i capitoli raccolti e conserva i contratti lunghi", async () => {
    const testoContratto = "Condizioni complete del documento. ".repeat(700);
    localStorage.setItem("ui-documento-raccolto", JSON.stringify({ ...bozzaVuota(), ivaModalita: "applicata", ivaAliquota: "22", condizioniContrattuali: testoContratto, voci: Array.from({ length: 8 }, (_, n) => ({ ...voceVuota(), capitolo: `Capitolo ${n + 1}`, descrizione: `Voce ${n + 1}`, quantita: "1", prezzo: "10" })) }));
    render(<ComputoNativoEditor initialFase={4} storageKey="ui-documento-raccolto" />);
    expect(within(screen.getByRole("region", { name: "Capitoli" })).getAllByRole("switch")).toHaveLength(8);
    fireEvent.click(screen.getByRole("switch", { name: "Capitolo Capitolo 1 nel documento" }));
    expect(screen.getByLabelText("Importi del documento")).toHaveTextContent("70,00 €");
    expect(screen.getByLabelText("Importi del documento")).toHaveTextContent("85,40 €");
    expect(screen.getByText("Capitoli inclusi nel PDF")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Leggi e modifica" }));
    expect(await screen.findByRole("textbox", { name: "Condizioni contrattuali" }, { timeout: 15000 })).toHaveTextContent(testoContratto.trim());
    await waitFor(() => expect(leggiBozzaComputo(localStorage.getItem("ui-documento-raccolto")!).condizioniContrattuali).toBe(testoContratto));
  });
  // L'ambiente di prova non misura il testo: il foglio del contratto lo chiede per scorrere fino al cursore.
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  it("mostra il contratto già impaginato, coi dati veri al posto dei campi", async () => {
    localStorage.setItem("ui-contratto", JSON.stringify({ ...bozzaVuota(), committente: "Mario Rossi", condizioniContrattuali: "## 1. Oggetto\nPer **{{cliente.nome_completo}}** presso {{cantiere.indirizzo}}.", voci: [{ ...voceVuota(), descrizione: "Posa", quantita: "10", prezzo: "100" }] }));
    render(<ComputoNativoEditor initialFase={4} storageKey="ui-contratto" />);
    fireEvent.click(screen.getByRole("button", { name: "Leggi e modifica" }));
    const foglio = await screen.findByRole("textbox", { name: "Condizioni contrattuali" }, { timeout: 15000 });
    expect(within(foglio).getByRole("heading", { name: "1. Oggetto" })).toBeInTheDocument();
    expect(foglio).not.toHaveTextContent(/[#*{]/);
    expect(foglio.querySelector("strong")).toHaveTextContent("Mario Rossi");
    expect(within(foglio).getByTitle("Indirizzo dei lavori")).toHaveTextContent("Indirizzo dei lavori");
    expect(screen.getByText(/quelli che mancano: Indirizzo dei lavori/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Inserisci un dato" }));
    fireEvent.click(await screen.findByRole("button", { name: /Nome dell'azienda/ }));
    await waitFor(() => expect(leggiBozzaComputo(localStorage.getItem("ui-contratto")!).condizioniContrattuali).toContain("{{azienda.ragione_sociale}}"));
  });
  describe("passo Documento", () => {
    const apri = (patch: Partial<ReturnType<typeof bozzaVuota>> = {}, props = {}) => {
      localStorage.setItem("ui-documento", JSON.stringify({ ...bozzaVuota(), condizioniContrattuali: "Contratto", voci: [{ ...voceVuota(), descrizione: "Posa", quantita: "10", prezzo: "100" }], ...patch }));
      return render(<ComputoNativoEditor initialFase={4} storageKey="ui-documento" {...props} />);
    };
    const salvata = () => leggiBozzaComputo(localStorage.getItem("ui-documento")!);
    const sezione = (nome: string) => screen.getByRole("switch", { name: `Sezione ${nome}` });

    it("dice quali parti sono ancora vuote e porta dove si compilano", () => {
      apri();
      for (const nome of ["Detrazione fiscale", "Cronoprogramma", "Note", "Piano dei pagamenti"]) expect(screen.getByRole("button", { name: `Compila: ${nome}` })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Compila: Condizioni contrattuali" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Compila: Note" }));
      expect(screen.getByRole("region", { name: "Note" })).toHaveFocus();
    });
    it("spegnere le note non spegne più contratto e pagamenti", async () => {
      apri({ condizioni: "Nota mia" });
      fireEvent.click(sezione("Note"));
      expect(sezione("Condizioni contrattuali")).toBeChecked();
      await waitFor(() => expect(salvata().sezioniPdf).toMatchObject({ note: false, contrattuali: true, pagamenti: true }));
      expect(intestazioneDocumentoComputo(salvata(), {})).toMatchObject({ condizioni: "", condizioniContrattuali: "Contratto" });
    });
    it("una bozza vecchia con le condizioni spente resta com'era, e si riaccende una parte alla volta", async () => {
      apri({ condizioni: "Nota mia", mostraCondizioni: false });
      for (const nome of ["Note", "Piano dei pagamenti", "Condizioni contrattuali"]) expect(sezione(nome)).not.toBeChecked();
      fireEvent.click(sezione("Condizioni contrattuali"));
      await waitFor(() => expect(salvata()).toMatchObject({ mostraCondizioni: true, sezioniPdf: { note: false, pagamenti: false, contrattuali: true } }));
      expect(intestazioneDocumentoComputo(salvata(), {})).toMatchObject({ condizioni: "", condizioniContrattuali: "Contratto" });
    });
    it("blocca le parti che il formato o il modello dell'azienda non stampano", async () => {
      apri({}, { modello: modelloComputoSchema.parse({ mostraFirma: false }) });
      expect(sezione("Accettazione e firme")).toBeDisabled();
      expect(sezione("Accettazione e firme")).toHaveAttribute("title", "Spenta nel modello dell'azienda");
      await scegliFormato("Elenco prezzi unitari");
      expect(sezione("Copertina")).toBeDisabled();
      expect(sezione("Lavorazioni")).toBeChecked();
      await scegliFormato("Preventivo cliente");
      expect(sezione("Copertina")).toBeEnabled();
      expect(sezione("Copertina")).toBeChecked();
    });
    it("la detrazione si sceglie con due tocchi e mostra il conto", async () => {
      apri();
      const scegli = (nome: string) => fireEvent.click(screen.getByRole("radio", { name: nome }));
      expect(screen.queryByLabelText("Percentuale")).not.toBeInTheDocument();
      scegli("Ristrutturazione");
      expect(screen.getByLabelText("Conto della detrazione")).toHaveTextContent("500,00 €");
      scegli("Altre case");
      expect(screen.getByLabelText("Conto della detrazione")).toHaveTextContent("360,00 €");
      scegli("Ecobonus");
      expect(screen.getByRole("radio", { name: "Altre case" })).toBeChecked();
      await waitFor(() => expect(salvata().detrazione.tipo).toBe("ecobonus-altre"));
      scegli("Altra");
      expect(screen.getByRole("alert")).toHaveTextContent("Scrivi la percentuale");
      scegli("Nessuna");
      await waitFor(() => expect(salvata().detrazione.tipo).toBe("nessuna"));
    });
    it("prepara i tempi dai capitoli e corregge le fasi nel pop-up", async () => {
      apri();
      fireEvent.click(screen.getByRole("button", { name: "Parti dai capitoli" }));
      expect(screen.queryByLabelText("Nome della fase 1")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Modifica le fasi" }));
      fireEvent.change(screen.getByLabelText("Nome della fase 1"), { target: { value: "Demolizioni" } });
      fireEvent.click(screen.getByRole("button", { name: "Fatto" }));
      expect(screen.getByText("Demolizioni")).toBeInTheDocument();
      expect(sezione("Cronoprogramma")).toBeChecked();
      fireEvent.click(sezione("Cronoprogramma"));
      await waitFor(() => expect(salvata()).toMatchObject({ mostraCronoprogrammaPdf: false, sezioniPdf: { cronoprogramma: false } }));
    });
    it("scrive note, inclusioni, esclusioni e tempi nello stesso riquadro, senza mischiarli", async () => {
      apri();
      fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: "Prima nota" } });
      fireEvent.click(screen.getByRole("tab", { name: "Escluso" }));
      expect(screen.getByRole("textbox", { name: "Esclusioni e limiti" })).toHaveValue("");
      fireEvent.change(screen.getByRole("textbox", { name: "Esclusioni e limiti" }), { target: { value: "Ponteggi" } });
      fireEvent.click(screen.getByRole("tab", { name: /^Note/ }));
      expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("Prima nota");
      await waitFor(() => expect(salvata()).toMatchObject({ condizioni: "Prima nota", esclusioni: "Ponteggi", inclusioni: "", tempi: "" }));
    });
  });
  it("crea una voce, salva e genera il PDF con i dati dell'editor", async () => {
    const { unmount } = render(<ComputoNativoEditor initialFase={2} storageKey="ui-test" />);
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi lavorazione" }));
    change("Descrizione voce 1", "Posa pavimento"); change("Quantità voce 1", "12,5");
    // Una bozza progressiva può essere esportata con subtotale e prezzo aperto espliciti.
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeEnabled();
    expect(screen.getByLabelText("Importi del documento")).toHaveTextContent("—");
    expect(screen.getAllByText("Parziale").length).toBeGreaterThan(0);
    change("Prezzo voce 1", "0");
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeEnabled();
    change("Prezzo voce 1", "20");
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeEnabled();
    await waitFor(() => expect(screen.getByRole("status", { name: "Salvataggio bozza" })).toHaveTextContent("Salvato su questo dispositivo"));
    expect(leggiBozzaComputo(localStorage.getItem("ui-test")!).voci[0].quantita).toBe("12,5");
    fireEvent.click(screen.getByRole("button", { name: "Scarica preventivo" }));
    await waitFor(() => expect(esporta).toHaveBeenCalled());
    expect(esporta.mock.calls[0][0][0]).toMatchObject({ quantita: 12.5, importo_computo: 250 });
    unmount(); render(<ComputoNativoEditor initialFase={2} storageKey="ui-test" />);
    fireEvent.click(screen.getByRole("button", { name: "Apri voce 1" }));
    expect(screen.getByLabelText("Descrizione della lavorazione")).toHaveValue("Posa pavimento");
  });
  it("duplica, elimina e annulla senza perdere la lavorazione", () => {
    render(<ComputoNativoEditor initialFase={2} storageKey="ui-test" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi lavorazione" })); change("Descrizione voce 1", "Muratura");
    fireEvent.click(screen.getByRole("button", { name: "Apri voce 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Duplica voce" }));
    const riepilogo = () => screen.getByLabelText("Riepilogo del computo");
    expect(riepilogo()).toHaveTextContent(/^2 voci/);
    fireEvent.click(screen.getByRole("button", { name: "Elimina voce" })); expect(riepilogo()).toHaveTextContent(/^1 voce\b/);
    fireEvent.click(screen.getByRole("button", { name: "Annulla ultima modifica" })); expect(riepilogo()).toHaveTextContent(/^2 voci/);
  });
  it("una formula errata blocca il PDF e si può correggere", () => {
    render(<ComputoNativoEditor initialFase={2} storageKey="ui-test" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi lavorazione" }));
    change("Descrizione voce 1", "Pavimento"); change("Prezzo voce 1", "20");
    fireEvent.click(screen.getByRole("button", { name: "Mostra misure voce 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Misura" })); change("formula misura 1", "1/0");
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeDisabled();
    change("formula misura 1", "4*3"); expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeEnabled();
    expect(screen.getByLabelText("Quantità voce 1 dalle misure")).toHaveTextContent("12");
  });
  it("non sostituisce una bozza corrotta con un computo vuoto", async () => {
    localStorage.setItem("ui-test", "corrotto"); render(<ComputoNativoEditor initialFase={2} storageKey="ui-test" />);
    expect(screen.getByRole("alert")).toHaveTextContent("non è leggibile");
    expect(screen.getByRole("button", { name: "Aggiungi lavorazione" })).toBeDisabled();
    expect(localStorage.getItem("ui-test")).toBe("corrotto");
  });
  it("se lo spazio locale non è disponibile conserva l'editor modificabile", async () => {
    const spy = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new DOMException("Spazio esaurito", "QuotaExceededError"); });
    try {
      render(<ComputoNativoEditor initialFase={2} storageKey="ui-quota" />);
      fireEvent.click(screen.getByRole("button", { name: "Aggiungi lavorazione" }));
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Salvataggio locale non riuscito"));
      expect(screen.getByLabelText("Descrizione voce 1")).toBeEnabled();
      // La copia di sicurezza compare nell'avviso, dove l'occhio già sta.
      expect(screen.getByRole("button", { name: "Scarica una copia della bozza" })).toBeEnabled();
    } finally { spy.mockRestore(); }
  });
  it("conflitti fra schede bloccano la modifica invece di perdere dati", () => {
    render(<ComputoNativoEditor initialFase={2} storageKey="ui-test" />);
    const altro = JSON.stringify({ ...bozzaVuota(), voci: [voceVuota()] }); localStorage.setItem("ui-test", altro);
    fireEvent(window, new StorageEvent("storage", { key: "ui-test", newValue: altro }));
    expect(screen.getByRole("alert")).toHaveTextContent("altra scheda");
    expect(screen.getByRole("button", { name: "Aggiungi lavorazione" })).toBeDisabled();
  });
  it("senza prezzi permette di scaricare il computo metrico con sole quantità", async () => {
    render(<ComputoNativoEditor initialFase={2} storageKey="ui-test" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi lavorazione" }));
    change("Descrizione voce 1", "Demolizione"); change("Quantità voce 1", "12");
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Avanti" })); fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    await scegliFormato("Computo senza prezzi");
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeEnabled();
  });
  // 11/11/2026: un piano di pagamento a metà fermava il documento, e il piano a metà lo lasciava un preset.
  it("un piano che non fa 100% non ferma il PDF e si ripara con un pulsante", async () => {
    // Com'erano scritte le rate prima dell'11/11/2026: lo schema le converte da sé.
    const rata = (descrizione: string, percentuale: string, quando: string) =>
      ({ id: crypto.randomUUID(), descrizione, percentuale, quando, giorno: null as number | null, giorniPagamento: 0 });
    localStorage.setItem("ui-piano", JSON.stringify({ ...bozzaVuota(), titolo: "Edificio", voci: [{ ...voceVuota(), descrizione: "Scavo", quantita: "10", prezzo: "100" }],
      pianoPagamenti: { rate: [rata("Acconto", "0", "firma"), rata("1° SAL mensile", "10", "sal")] } }));
    render(<ComputoNativoEditor initialFase={3} storageKey="ui-piano" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Le rate sommano il 10%");
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Riporta le rate a 100%" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByLabelText("Percentuale della rata 2")).toHaveValue("100");
  });
  it("una lavorazione da quantificare dopo non ferma il documento", async () => {
    localStorage.setItem("ui-da-quantificare", JSON.stringify({ ...bozzaVuota(), titolo: "Edificio", voci: [
      { ...voceVuota(), descrizione: "Scavo", quantita: "10", prezzo: "100" },
      { ...voceVuota(), descrizione: "Opere di completamento", unita: "", quantita: "", prezzo: "", daQuantificare: true },
    ] }));
    render(<ComputoNativoEditor initialFase={2} storageKey="ui-da-quantificare" />);
    expect(screen.getByRole("button", { name: "Scarica preventivo" })).toBeEnabled();
    expect(screen.getByLabelText("Importi del documento")).toHaveTextContent("—");
    fireEvent.click(screen.getByRole("button", { name: "Scarica preventivo" }));
    await waitFor(() => expect(esporta).toHaveBeenCalledOnce());
    const voci = esporta.mock.calls[0][0] as Array<{ importo_computo: number | null; da_quantificare?: boolean }>;
    expect(voci[1]).toMatchObject({ importo_computo: null, da_quantificare: true });
  });
  it("un piano di partenza non cancella le rate scritte a mano senza chiedere", async () => {
    localStorage.setItem("ui-preset", JSON.stringify({ ...bozzaVuota(), titolo: "Edificio", voci: [{ ...voceVuota(), descrizione: "Scavo", quantita: "10", prezzo: "100" }],
      pianoPagamenti: { rate: [{ id: crypto.randomUUID(), descrizione: "Come d'accordo", percentuale: "100", quando: "fine", giorno: null, giorniPagamento: 0 }] } }));
    render(<ComputoNativoEditor initialFase={3} storageKey="ui-preset" />);
    const menu = screen.getByRole("button", { name: "Cambia piano" }); fireEvent.keyDown(menu, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "30 · 40 · 30" }));
    expect(screen.getByRole("alert")).toHaveTextContent("sostituisce la rata che hai scritto");
    expect(screen.getByLabelText("Nome della rata 1")).toHaveValue("Come d'accordo");
    fireEvent.click(screen.getByRole("button", { name: "Sostituisci" }));
    await waitFor(() => expect(screen.getByRole("combobox", {name:"Tipo di rata 1"})).toHaveTextContent("Acconto"));
  });
});

it('separa il subtotale conosciuto dai totali finali quando una voce progressiva ha il prezzo aperto',()=>{
 const completa={...voceVuota(),descrizione:'Posa confermata',quantita:'6',prezzo:'40',progressione_dati:progressioneIniziale({quantita:6,vendita:40})};
 const aperta={...voceVuota(),descrizione:'Rivestimento da valorizzare',quantita:'19,32',prezzo:'',progressione_dati:progressioneIniziale({quantita:19.32,vendita:null})};
 localStorage.setItem('ui-subtotale-progressivo',JSON.stringify({...bozzaVuota(),voci:[completa,aperta]}));
 render(<ComputoNativoEditor initialFase={2} storageKey="ui-subtotale-progressivo"/>);
 const importi=screen.getByLabelText('Importi del documento');
 expect(importi).not.toHaveTextContent('240,00');expect(importi).not.toHaveTextContent('292,80');
 expect(importi).toHaveTextContent('—');
 expect(screen.getAllByText('Parziale').length).toBeGreaterThan(0);
 expect(screen.queryByText(/^Subtotale valorizzato:/)).toBeNull();
 const azione=screen.getByRole('button',{name:/Da completare/});
 expect(screen.getByRole('heading',{name:'Lavorazioni'}).parentElement).toContainElement(azione);
 fireEvent.click(screen.getByRole('button',{name:/Economia/}));
 const riepilogoEconomia = within(screen.getByRole('region',{name:'Importi del preventivo'}));
 expect(riepilogoEconomia.getByText('Imponibile parziale')).toBeInTheDocument();
 expect(riepilogoEconomia.getByText('240,00 €')).toBeInTheDocument();
 expect(riepilogoEconomia.getByText(/Importo da completare/)).toBeInTheDocument();
});


it('Da completare punta il campo reale della voce dopo aver chiuso il pannello',async()=>{
 const voce={...voceVuota(),descrizione:'Finitura da completare',quantita:'',prezzo:'',progressione_dati:progressioneIniziale({quantita:null,vendita:null,materiale:''})};
 localStorage.setItem('ui-focus-progressivo',JSON.stringify({...bozzaVuota(),voci:[voce]}));
 render(<ComputoNativoEditor initialFase={2} storageKey="ui-focus-progressivo"/>);
 for(const [campo,label] of [['vendita','Prezzo voce 1'],['quantita','Quantità voce 1'],['materiale','Materiale o soluzione · Stato']] as const){
  fireEvent.click(screen.getByRole('button',{name:/Da completare/}));
  const pannello=await screen.findByRole('dialog',{name:'Da completare'});
  fireEvent.change(within(pannello).getByRole('combobox',{name:'Campo'}),{target:{value:campo}});
  fireEvent.click(within(pannello).getByRole('button',{name:'Completa il dato'}));
  await waitFor(()=>expect(screen.queryByRole('dialog',{name:'Da completare'})).toBeNull());
  await waitFor(()=>expect(screen.getByLabelText(label,{exact:true})).toHaveFocus());
 }
 expect(screen.getByLabelText('Prezzo voce 1',{exact:true})).toHaveValue('');
 expect(screen.getByLabelText('Quantità voce 1',{exact:true})).toHaveValue('');
});
