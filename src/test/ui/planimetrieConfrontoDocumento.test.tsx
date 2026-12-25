import { MemoryRouter } from "react-router-dom";
import { StatoVerificaDocumento } from "@/components/planimetrie/ControlloPrimaDellUso";
import { creaInterventoEdilizio } from "../../../shared/planimetrie/interventiEdilizi.ts";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { bagnoConSigla, bagnoDaVerificare } from "../fixtures/bagnoDaVerificare";
import { ConfrontoDocumentoPianta } from "@/components/planimetrie/ConfrontoDocumentoPianta";
import { valoreSulDisegno, verificheDelDocumento } from "../../../shared/planimetrie/verificaDocumento.ts";
import type { ArchivioRicalco } from "@/lib/planimetrie/ricalco";

const VOCI = ["", "Profondità: 423 oppure 421,5 cm, da verificare", "Vano porta: 87 oppure 100,5 cm, da verificare", "Verso portafinestra non riconosciuto"];
const vaiA = (n: number) => {
  fireEvent.click(screen.getByRole("button", { name: "Vedi tutte" }));
  fireEvent.click(within(screen.getByRole("list", { name: "Tutte le verifiche" })).getAllByRole("button")[n - 1]);
};

beforeEach(() => {
  const BaseURL = URL;
  vi.stubGlobal("URL", class extends BaseURL { static createObjectURL() { return "blob:bagno-originale"; } static revokeObjectURL() {} });
});

it("mostra foto e quote alternative; una scelta non modifica nulla finché non si applica e conferma", () => {
  const aggiornamenti = vi.fn();
  const seleziona = vi.fn();
  function Confronto() {
    const [d, setD] = useState(bagnoDaVerificare);
    return <><ConfrontoDocumentoPianta documento={d} sorgente={{ file: new Blob(["foto"], { type: "image/png" }), nome: "bagno.png" }} onAggiorna={(n) => { aggiornamenti(n); setD(n); }} onSeleziona={seleziona} /><output aria-label="Profondità attuale">{valoreSulDisegno(d, verificheDelDocumento(d)[0])}</output></>;
  }
  render(<QueryClientProvider client={new QueryClient()}><Confronto /></QueryClientProvider>);
  expect(screen.getByRole("img", { name: "Foto originale da confrontare con la pianta" })).toHaveAttribute("src", "blob:bagno-originale");
  const quota = within(screen.getByRole("region", { name: "Profondità: 423 oppure 421,5 cm, da verificare" }));
  expect(quota.getByRole("button", { name: "423 cm" })).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(quota.getByRole("button", { name: "421,5 cm" }));
  expect(aggiornamenti).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Profondità attuale")).toHaveTextContent("423");
  fireEvent.click(quota.getByRole("button", { name: "Evidenzia foto e pianta" }));
  expect(seleziona).toHaveBeenCalledWith(expect.objectContaining({ riferimento: expect.objectContaining({ tipo: "locale", campo: "profondita" }) }));
  fireEvent.click(quota.getByRole("button", { name: "Usa questa misura" }));
  expect(screen.getByLabelText("Profondità attuale")).toHaveTextContent("421.5");
  expect(screen.getByRole("region", { name: VOCI[2] })).toBeInTheDocument();
  vaiA(1);
  expect(screen.getByText("Verificata: 421,5 cm")).toBeInTheDocument();
  expect(screen.getByText(/^Completa le verifiche per 3D, render, computo e PDF definitivo/)).toBeInTheDocument();
});

it("un verso sconosciuto resta aperto e spiega come correggerlo sul disegno", () => {
  const aggiorna = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={bagnoDaVerificare()} onAggiorna={aggiorna} /></QueryClientProvider>);
  vaiA(3);
  const verso = within(screen.getByRole("region", { name: "Verso portafinestra non riconosciuto" }));
  fireEvent.change(verso.getByRole("textbox"), { target: { value: "Il verso non è leggibile" } });
  fireEvent.click(verso.getByRole("button", { name: "Conferma" }));
  expect(verso.getByRole("alert")).toHaveTextContent("Imposta il verso");
  expect(aggiorna).not.toHaveBeenCalled();
});

it("apre foto grande e pianta, aumenta lo zoom e collega una zona senza confermare la quota", () => {
  const documento = bagnoDaVerificare();
  const aggiorna = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={documento} sorgente={{ file: new Blob(["foto"]), nome: "bagno.png" }} onAggiorna={aggiorna} /></QueryClientProvider>);
  const quota = within(screen.getByRole("region", { name: "Profondità: 423 oppure 421,5 cm, da verificare" }));
  fireEvent.click(quota.getByRole("button", { name: "Evidenzia foto e pianta" }));
  fireEvent.click(screen.getByRole("button", { name: "Apri foto grande e confronto" }));
  const dialogo = within(screen.getByRole("dialog"));
  expect(dialogo.getByRole("img", { name: "Pianta di confronto con quota evidenziata" })).toBeInTheDocument();
  expect(dialogo.getByRole("img", { name: /Quota evidenziata sulla pianta: Profondità/ })).toBeInTheDocument();
  fireEvent.click(dialogo.getByRole("button", { name: "Ingrandisci foto grande" }));
  expect(dialogo.getByLabelText("Zoom foto grande")).toHaveTextContent("150%");
  expect(aggiorna).not.toHaveBeenCalled();
  fireEvent.click(dialogo.getByRole("button", { name: "Segna quota sulla foto" }));
  const foto = dialogo.getByTestId("foto-grande-annotabile");
  vi.spyOn(foto, "getBoundingClientRect").mockReturnValue({ x: 10, y: 20, left: 10, top: 20, width: 200, height: 200, right: 210, bottom: 220, toJSON() {} });
  fireEvent.click(foto, { clientX: 50, clientY: 80 });
  fireEvent.click(foto, { clientX: 90, clientY: 100 });
  expect(aggiorna).toHaveBeenCalledTimes(1);
  const salvata = aggiorna.mock.calls[0][0];
  expect(salvata.letturaDocumento.verifiche[0].zoneFoto[0]).toMatchObject({ x: 0.2, y: 0.3, larghezza: 0.2 });
  expect(salvata.livelli).toEqual(documento.livelli);
  expect(verificheDelDocumento(salvata).every((v) => !v.conferma)).toBe(true);
});

it("mostra lo scarto del contorno e il ritaglio, applica la nuova scala soltanto dopo l'anteprima", () => {
  const d = bagnoDaVerificare();
  const locale = d.livelli[0].fatto.locali[0];
  const descrizione = "Legenda: Autorimessa, 46,5 (unità di superficie da confermare sul foglio). Confronta il valore con il contorno del locale.";
  d.letturaDocumento!.verifiche = [{ id: "legenda-area-2", tipo: "nota", descrizione,
    riferimento: { livelloId: d.livelli[0].id, oggettoId: locale.id, tipo: "locale", campo: "contorno" },
    zoneFoto: [{ x: .4, y: .3, larghezza: .06, altezza: .03 }] }];
  const salva = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={d} sorgente={{ file: new Blob(["foglio"]), nome: "foto.jpg" }} onAggiorna={salva} /></QueryClientProvider>);
  const scheda = within(screen.getByRole("region", { name: descrizione }));
  expect(screen.getByRole("img", { name: "Ritaglio del documento · zona 1" })).toBeInTheDocument();
  expect(scheda.getByText("46,5 m²?")).toBeInTheDocument();
  fireEvent.click(scheda.getByRole("button", { name: "Calibra da una misura nota" }));
  fireEvent.change(scheda.getByLabelText("Distanza verificata (cm)"), { target: { value: "400" } });
  expect(scheda.getByText("Anteprima della scala")).toBeInTheDocument();
  expect(salva).not.toHaveBeenCalled();
  fireEvent.click(scheda.getByRole("button", { name: "Conferma scala del piano" }));
  expect(salva).toHaveBeenCalledTimes(1);
  const salvato = salva.mock.calls[0][0];
  expect(salvato.livelli[0].riscontroScala).toMatchObject({ stato: "confermata_su_locale", asse: "x", distanzaCm: 400, localeId: locale.id });
  expect(verificheDelDocumento(salvato).every(v => !v.conferma)).toBe(true);
});

it("distingue i controlli tecnici del computo dai vincoli del render", () => {
  const d = structuredClone(bilocale) as unknown as Planimetria;
  const piano = d.livelli[0];
  piano.proposte = [{ ...structuredClone(piano.fatto), id: "p", nome: "Proposta", interventiEdilizi: [creaInterventoEdilizio("risanamento", "i")] }];
  render(<StatoVerificaDocumento documento={d} />);
  expect(screen.getByText("Render AI: pronto")).toBeVisible();
  expect(screen.getByText("Vista 3D: pronto")).toBeVisible();
  expect(screen.getByText("Computo: da verificare")).toBeVisible();
  expect(screen.getByText("PDF definitivo: da verificare")).toBeVisible();
});

it("porta al controllo preciso, mantiene la quota mentre si cerca e rifiuta input vuoti", () => {
  const d = bagnoDaVerificare();
  const salva = vi.fn();
  const { unmount } = render(<MemoryRouter><StatoVerificaDocumento documento={d} modifica="/editor?muro=vecchio&extra=1" /></MemoryRouter>);
  const link = screen.getByRole("link", { name: /Vano porta/ }) as HTMLAnchorElement;
  const params = new URL(link.href).searchParams;
  expect(params.get("verifica")).toBe("lettura-2");
  expect(params.get("extra")).toBe("1");
  expect(params.has("muro")).toBe(false);
  unmount();
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={d} verificaIniziale="lettura-2" onAggiorna={salva} /></QueryClientProvider>);
  expect(screen.getByRole("region", { name: VOCI[2] })).toBeInTheDocument();
  fireEvent.click(screen.getByText("Usa questa misura"));
  expect(screen.getByText(/Inserisci una misura in centimetri/)).toBeVisible();
  fireEvent.click(screen.getByText("87 cm"));
  fireEvent.click(screen.getByRole("button", { name: "Vedi tutte" }));
  expect(screen.getByLabelText(/Quota verificata in cm/)).toHaveValue("87");
  fireEvent.click(screen.getByRole("button", { name: "Voce successiva" }));
  expect(screen.getByRole("region", { name: VOCI[3] })).toBeInTheDocument();
  expect(salva).not.toHaveBeenCalled();
});

it("una nota rapida riempie la nota del controllo con un tocco", () => {
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={bagnoDaVerificare()} onAggiorna={vi.fn()} /></QueryClientProvider>);
  vaiA(3);
  const verso = within(screen.getByRole("region", { name: "Verso portafinestra non riconosciuto" }));
  fireEvent.click(verso.getByRole("button", { name: "Misurato in cantiere" }));
  expect(verso.getByRole("textbox")).toHaveValue("Misurato in cantiere");
});

it("fa domande semplici e tiene sotto il testo della lettura", () => {
  const d = bagnoDaVerificare();
  const verifiche = d.letturaDocumento!.verifiche!;
  verifiche.push({ id: "lettura-9", tipo: "quota", descrizione: "Lunghezza della vasca: 145 scritta nel riquadro, 150 quota del muro accanto",
    riferimento: { ...verifiche[0].riferimento!, campo: "contorno" }, valoriLettiCm: [145, 150] });
  const salva = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={d} onAggiorna={salva} /></QueryClientProvider>);
  expect(screen.getByText("Bagno: quanto misura dall’alto in basso?")).toBeVisible();
  expect(screen.getByText(VOCI[1])).toBeVisible();
  vaiA(3);
  expect(screen.getByText("Portafinestra: da che parte si apre?")).toBeVisible();
  vaiA(4);
  expect(screen.getByText("Lunghezza della vasca: qual è la misura giusta?")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "150 cm" }));
  fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
  const salvata = salva.mock.calls[0][0].letturaDocumento.verifiche.find((v: { id: string }) => v.id === "lettura-9");
  expect(salvata.conferma.nota).toBe("Misura giusta: 150 cm");
  expect(salvata.descrizione).toContain("145 scritta nel riquadro");
});

it("la scala è la prima cosa: se torna non cambia il disegno, altrimenti lo ridimensiona", () => {
  const d = bagnoDaVerificare();
  d.livelli[0].riscontroScala = { stato: "da_verificare" };
  const salva = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={d} onAggiorna={salva} /></QueryClientProvider>);
  expect(screen.getByRole("region", { name: "Prima cosa: la scala" })).toBeVisible();
  expect(screen.queryByRole("region", { name: VOCI[1] })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Conferma la scala" })).toBeDisabled();
  const scrivi = (v: string) => fireEvent.change(screen.getByLabelText("Misura vera (cm)"), { target: { value: v } });
  scrivi("194,5");
  fireEvent.click(screen.getByRole("button", { name: "Conferma la scala" }));
  expect(salva.mock.calls[0][1]).toBe(true);
  expect(salva.mock.calls[0][0].livelli[0].fatto).toEqual(d.livelli[0].fatto);
  expect(salva.mock.calls[0][0].livelli[0].riscontroScala).toMatchObject({ stato: "confermata_su_locale", asse: "x", distanzaCm: 194.5 });
  fireEvent.click(screen.getByRole("button", { name: "Voce precedente" }));
  scrivi("389");
  fireEvent.click(screen.getByRole("button", { name: "Conferma la scala" }));
  const xs = salva.mock.calls[1][0].livelli[0].fatto.locali[0].contorno.map((p: { x: number }) => p.x);
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(389, 3);
});

it("una lettera sola sul foglio: la domanda ha i bottoni, un tocco disegna e si può cambiare idea", () => {
  let attuale = bagnoConSigla();
  const tipi = () => attuale.livelli[0].fatto.elementi.map(e => e.tipo);
  function Confronto() {
    const [d, setD] = useState(attuale);
    return <ConfrontoDocumentoPianta documento={d} onAggiorna={n => { attuale = n; setD(n); }} onSeleziona={vi.fn()} />;
  }
  render(<QueryClientProvider client={new QueryClient()}><Confronto /></QueryClientProvider>);
  const voce = () => within(screen.getByRole("region", { name: /Sul foglio c'è scritto solo «D\.»/ }));
  const vaiAllaSigla = () => {
    fireEvent.click(screen.getByRole("button", { name: "Vedi tutte" }));
    fireEvent.click(within(screen.getByRole("list", { name: "Tutte le verifiche" })).getByRole("button", { name: /«D\.»/ }));
  };
  // è la prima domanda che si vede, in parole semplici, e non c'è un «Conferma» che la chiude senza rispondere
  expect(voce().getByText("Sul foglio c’è scritto solo «D.»: cosa c’è qui?")).toBeInTheDocument();
  expect(voce().getByText(/^Riquadro di 80 × 95 cm, tratteggiato sulla pianta/)).toBeInTheDocument();
  const risposte = () => within(voce().getByRole("group", { name: "Cosa c’è nel riquadro" })).getAllByRole("button");
  expect(risposte().map(b => b.textContent)).toEqual(["Doccia", "Lavabo", "WC", "Bidet", "Vasca", "Lavatrice", "Nessuno di questi"]);
  for (const b of risposte()) expect(b).toHaveAttribute("aria-pressed", "false");
  expect(voce().queryByRole("button", { name: "Conferma" })).not.toBeInTheDocument();
  expect(tipi()).toEqual(["vasca"]);

  fireEvent.click(voce().getByRole("button", { name: "Doccia" }));
  expect(tipi()).toEqual(["vasca", "doccia"]);
  // passa alla domanda dopo; tornando indietro si legge la risposta
  expect(screen.queryByRole("region", { name: /«D\.»/ })).not.toBeInTheDocument();
  vaiAllaSigla();
  expect(voce().getByText("Verificata · Doccia")).toBeInTheDocument();
  fireEvent.click(voce().getByRole("button", { name: "Riapri controllo" }));
  expect(voce().getByRole("button", { name: "Doccia" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(voce().getByRole("button", { name: "Nessuno di questi" }));
  expect(tipi()).toEqual(["vasca"]);
  vaiAllaSigla();
  expect(voce().getByText("Verificata · Nessun sanitario: non disegnato")).toBeInTheDocument();
});

// Dal vivo, 23/12/2026: su un portatile la domanda si leggeva due volte e i bottoni finivano sotto lo schermo.
it("accanto alla foto la domanda è scritta una volta sola e i bottoni vengono prima della spiegazione", () => {
  const foto = { file: new Blob(["foto"], { type: "image/png" }), nome: "bagno.png" };
  const { container } = render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={bagnoConSigla()} sorgente={foto} onAggiorna={vi.fn()} /></QueryClientProvider>);
  expect(container.textContent!.match(/cosa c.è qui\?/g)).toHaveLength(1);
  const risposte = screen.getByRole("group", { name: "Cosa c’è nel riquadro" });
  const spiegazione = screen.getByText(/^Riquadro di 80 × 95 cm, tratteggiato sulla pianta/);
  expect(risposte.compareDocumentPosition(spiegazione) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Indica dove si legge sulla foto" }));
  expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Segna quota sulla foto" })).toBeEnabled();
});

it("finché si parla della scala, accanto alla foto non compare la domanda dopo", () => {
  const d = bagnoConSigla();
  d.livelli[0].riscontroScala = { stato: "da_verificare" };
  const foto = { file: new Blob(["foto"], { type: "image/png" }), nome: "bagno.png" };
  const { container } = render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={d} sorgente={foto} onAggiorna={vi.fn()} /></QueryClientProvider>);
  expect(screen.getByRole("region", { name: "Prima cosa: la scala" })).toBeVisible();
  expect(screen.getByRole("img", { name: "Foto originale da confrontare con la pianta" })).toBeInTheDocument();
  expect(container).not.toHaveTextContent("D.");
  expect(screen.queryByRole("button", { name: "Indica dove si legge sulla foto" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Voce successiva" }));
  expect(screen.getByRole("group", { name: "Cosa c’è nel riquadro" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Indica dove si legge sulla foto" })).toBeInTheDocument();
});

it.each([[230, 38, ""], [250, 40, "18px"], [400, 40, "48px"]])("su uno schermo basso porta in vista la risposta, mai oltre il titolo: il resto lo cede la foto (fondo a %i)", (fondo, scorsa, cede) => {
  const riquadri = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const [top, bottom] = this.matches("[data-risposta]") ? [fondo - 32, fondo] : this.matches("section") ? [40, 500] : [0, 200];
    return { top, bottom, left: 0, right: 300, x: 0, y: top, width: 300, height: bottom - top, toJSON: () => ({}) };
  });
  try {
    render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={bagnoConSigla()} onAggiorna={vi.fn()} /></QueryClientProvider>);
    const zona = screen.getByRole("heading", { name: "Verifica una voce alla volta" }).closest<HTMLElement>(".overflow-y-auto")!;
    expect(zona.scrollTop).toBe(scorsa);
    expect(zona.closest("aside")!.style.getPropertyValue("--foto-cede")).toBe(cede);
    zona.scrollTop = 170;
    fireEvent.click(screen.getByRole("button", { name: "Voce successiva" }));
    expect(zona.scrollTop).toBe(scorsa);
  } finally { riquadri.mockRestore(); }
});

it.each([["sul telefono", 390, 2], ["con la finestra a metà schermo", 960, 2], ["da computer", 1440, 0]])("%s: la pagina porta le domande in vista all'apertura e quando arriva la foto, poi resta ferma", async (_dove, larghezza, volte) => {
  const prima = window.innerWidth, scorri = Element.prototype.scrollIntoView, sposta = vi.fn();
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: larghezza });
  Element.prototype.scrollIntoView = sposta;
  try {
    const d = bagnoConSigla();
    d.letturaDocumento!.sorgente = { percorso: "azienda/foglio.png", nome: "foglio.png" } as NonNullable<typeof d.letturaDocumento>["sorgente"];
    const archivio = { url: async () => "blob:foglio" } as unknown as ArchivioRicalco;
    render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={d} archivio={archivio} onAggiorna={vi.fn()} /></QueryClientProvider>);
    expect(sposta).toHaveBeenCalledTimes(Math.min(volte, 1));
    expect(await screen.findByRole("img", { name: "Foto originale da confrontare con la pianta" })).toBeInTheDocument();
    expect(sposta).toHaveBeenCalledTimes(volte);
    // passando da una domanda all'altra la pagina non si muove: chi guarda il disegno resta lì
    fireEvent.click(screen.getByRole("button", { name: "Voce successiva" }));
    fireEvent.click(screen.getByRole("button", { name: "Voce successiva" }));
    expect(sposta).toHaveBeenCalledTimes(volte);
    if (volte) expect(sposta.mock.contexts[0]).toBe(screen.getByRole("complementary", { name: "Confronto foto e pianta" }));
  } finally {
    Element.prototype.scrollIntoView = scorri;
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: prima });
  }
});

it("il davanzale si corregge dalla sua domanda; i tratti troppo piccoli non diventano bottoni", () => {
  const d = bagnoConSigla();
  const l = d.livelli[0], finestra = l.fatto.aperture.find(a => a.tipo === "finestra")!;
  const domanda = (id: string, campo: "altezza" | "larghezza", descrizione: string, valoriLettiCm: number[]) => ({ id, tipo: "quota" as const, descrizione, valoriLettiCm, riferimento: { livelloId: l.id, tipo: "apertura" as const, oggettoId: finestra.id, campo } });
  d.letturaDocumento!.verifiche = [domanda("lettura-1", "altezza", "Altezza del davanzale della finestra: «H sotto dav. 80» e «H sotto anta 82».", [80, 82]), domanda("lettura-2", "larghezza", "Larghezza della finestra presa dal tratto 60. Le quote 6 e 8 potrebbero indicare un rientro.", [60, 6, 8])];
  const salva = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={d} onAggiorna={salva} /></QueryClientProvider>);
  expect(screen.getByText("Finestra: quanto è alto il davanzale?")).toBeVisible();
  expect(screen.getByText("Sul disegno ora: 100 cm")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "80 cm" }));
  fireEvent.click(screen.getByRole("button", { name: "Usa questa misura" }));
  expect(salva.mock.calls[0][0].livelli[0].fatto.aperture.find((a: { id: string }) => a.id === finestra.id)).toMatchObject({ davanzale: 80, altezza: finestra.altezza });
  // Risposto, passa da sola alla domanda dopo.
  expect(screen.getByRole("button", { name: "60 cm" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "6 cm" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "8 cm" })).not.toBeInTheDocument();
});

it("in sola lettura le risposte si vedono ma non si toccano", () => {
  const aggiorna = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={bagnoConSigla()} onAggiorna={aggiorna} solaLettura /></QueryClientProvider>);
  const doccia = screen.getByRole("button", { name: "Doccia" });
  expect(doccia).toBeDisabled();
  fireEvent.click(doccia);
  expect(aggiorna).not.toHaveBeenCalled();
});
