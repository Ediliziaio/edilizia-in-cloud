import { MemoryRouter } from "react-router-dom";
import { StatoVerificaDocumento } from "@/components/planimetrie/ControlloPrimaDellUso";
import { creaInterventoEdilizio } from "../../../shared/planimetrie/interventiEdilizi.ts";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { bagnoDaVerificare } from "../fixtures/bagnoDaVerificare";
import { ConfrontoDocumentoPianta } from "@/components/planimetrie/ConfrontoDocumentoPianta";
import { valoreSulDisegno, verificheDelDocumento } from "../../../shared/planimetrie/verificaDocumento.ts";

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
  fireEvent.click(quota.getByRole("button", { name: "Applica quota e conferma" }));
  expect(screen.getByLabelText("Profondità attuale")).toHaveTextContent("421.5");
  expect(screen.getByLabelText("Controllo selezionato")).toHaveValue("lettura-2");
  fireEvent.change(screen.getByLabelText("Controllo selezionato"), { target: { value: "lettura-1" } });
  expect(screen.getByText("Verificata: 421,5 cm")).toBeInTheDocument();
  expect(screen.getByText(/Render AI: da verificare/)).toBeInTheDocument();
});

it("un verso sconosciuto resta aperto e spiega come correggerlo sul disegno", () => {
  const aggiorna = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={bagnoDaVerificare()} onAggiorna={aggiorna} /></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText("Controllo selezionato"), { target: { value: "lettura-3" } });
  const verso = within(screen.getByRole("region", { name: "Verso portafinestra non riconosciuto" }));
  fireEvent.change(verso.getByRole("textbox"), { target: { value: "Il verso non è leggibile" } });
  fireEvent.click(verso.getByRole("button", { name: "Confermo il controllo" }));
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
  expect(screen.getByLabelText("Controllo selezionato")).toHaveValue("lettura-2");
  fireEvent.click(screen.getByText("Applica quota e conferma"));
  expect(screen.getByText(/Inserisci una misura in centimetri/)).toBeVisible();
  fireEvent.click(screen.getByText("87 cm"));
  fireEvent.change(screen.getByLabelText("Cerca controllo"), { target: { value: "profondità" } });
  expect(screen.getByLabelText(/Quota verificata in cm/)).toHaveValue("87");
  fireEvent.click(screen.getByText(/Prossimo da verificare/));
  expect(screen.getByLabelText("Controllo selezionato")).toHaveValue("lettura-3");
  expect(salva).not.toHaveBeenCalled();
});

it("una nota rapida riempie la nota del controllo con un tocco", () => {
  render(<QueryClientProvider client={new QueryClient()}><ConfrontoDocumentoPianta documento={bagnoDaVerificare()} onAggiorna={vi.fn()} /></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText("Controllo selezionato"), { target: { value: "lettura-3" } });
  const verso = within(screen.getByRole("region", { name: "Verso portafinestra non riconosciuto" }));
  fireEvent.click(verso.getByRole("button", { name: "Misurato in cantiere" }));
  expect(verso.getByRole("textbox")).toHaveValue("Misurato in cantiere");
});
