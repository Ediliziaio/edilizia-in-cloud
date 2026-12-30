import { useReducer, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import { pavimentoDaCampione } from "../../../shared/planimetrie/materialiProgetto";
import { nuovaPlanimetria, type Planimetria } from "../../../shared/planimetrie/modello";
import * as dwgLocale from "@/lib/planimetrie/dwgLocale";
import type { Vista3DProps } from "@/components/planimetrie/Vista3DPigra";

const archivio = vi.hoisted(() => ({
  creaPlanimetria: vi.fn(),
  salvaNuovaVersione: vi.fn(),
  invoke: vi.fn(),
  upload: vi.fn(),
  documentoDopoRilettura: undefined as Planimetria | undefined,
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  functions: { invoke: archivio.invoke },
  storage: { from: () => ({ upload: archivio.upload, createSignedUrl: async () => ({ data: { signedUrl: "/tavola.png" } }) }) },
} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/planimetrie/Vista3DPigra", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/planimetrie/Vista3DPigra")>(),
  Vista3DPigra: ({ piante, anteprimaEditor, vistaClienteRichiesta, archivioRender, livelloIniziale }: Vista3DProps) => {
    const pianta = piante[anteprimaEditor?.vista === "fatto" ? "fatto" : "progetto"];
    return <>
      <output aria-label="Locali visibili nel 3D">{pianta.locali.map(l => l.nome).join(" · ")}</output>
      <output aria-label="Arredi visibili nel 3D">{pianta.elementi.length}</output>
      {vistaClienteRichiesta && <output aria-label="Presentazione cliente">{[vistaClienteRichiesta, livelloIniziale, archivioRender?.planimetriaId].join(" / ")}</output>}
      {anteprimaEditor?.confronto}
    </>;
  },
}));
vi.mock("@/lib/planimetrie/archivio", async (importOriginal) => {
  const vero = await importOriginal<typeof import("@/lib/planimetrie/archivio")>();
  return {
    ...vero,
    creaPlanimetria: archivio.creaPlanimetria,
    salvaNuovaVersione: archivio.salvaNuovaVersione,
    usePlanimetria: () => ({
      isLoading: false,
      error: null as Error | null,
      data: {
        riga: { id: "p1", titolo: "Bilocale di esempio", versione_corrente: 3 },
        versione: { numero: 3, documento: archivio.documentoDopoRilettura ?? bilocale },
      },
    }),
  };
});

import RenderPlanimetriaModifica from "@/pages/azienda/RenderPlanimetriaModifica";
import RenderPlanimetriaNuova from "@/pages/azienda/RenderPlanimetriaNuova";
import { EditorConSalvataggio } from "@/components/planimetrie/editor/EditorConSalvataggio";
import type { Riconoscitore } from "@/lib/planimetrie/dettatura";

class ResizeObserverFinto {
  observe() {}
  disconnect() {}
  unobserve() {}
}

/** La voce della stanza nell'elenco a destra. */
const vocePanello = (nome: string) => {
  const apri = screen.queryByRole("button", { name: "Stanze", pressed: false });
  if (apri) fireEvent.click(apri);
  return screen.getAllByRole("button").find((b) => b.textContent?.startsWith(nome)) as HTMLElement;
};

function monta(ui: React.ReactNode, percorso: string, rotta: string) {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[percorso]}>
        <Routes>
          <Route path={rotta} element={ui} />
          {rotta !== "/azienda/planimetrie/:id/modifica" && <Route path="/azienda/planimetrie/:id/modifica" element={<p>Editor della pianta salvata</p>} />}
          <Route path="/azienda/planimetrie/:id" element={<p>Scheda della pianta</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  // L'editor sceglie la versione compatta sotto i 1280 px, e la larghezza vera
  // è `window.innerWidth` (in jsdom 1024). Queste prove sono quelle da computer.
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1440 });
  vi.clearAllMocks();
  archivio.documentoDopoRilettura = undefined;
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverFinto;
});
// Il primo salvataggio cambia l'indirizzo della pagina: ogni prova riparte da quello di partenza.
afterEach(() => window.history.replaceState(null, "", "/"));

/** Da pianta nuova a pianta salvata senza lasciare l'editor: testata, stato e indirizzo sono i suoi. */
async function restaNellEditor(titolo: string, id: string) {
  expect(await screen.findByRole("heading", { name: titolo })).toBeInTheDocument();
  expect(screen.queryByLabelText("Nome della pianta")).toBeNull();
  expect(window.location.pathname).toBe(`/azienda/planimetrie/${id}/modifica`);
  expect(screen.queryByText("Scheda della pianta")).toBeNull();
}

describe("Modifica la pianta", () => {
  it("dalla chat della pianta salvata apre lo spaccato del piano e conserva l’archivio del PDF", async () => {
    monta(<RenderPlanimetriaModifica />, "/azienda/planimetrie/p1/modifica", "/azienda/planimetrie/:id/modifica");
    fireEvent.click(await screen.findByRole("button", { name: "Chat del disegno" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Scrivi alla chat del disegno" }), { target: { value: "Mostra lo spaccato 3D" } });
    fireEvent.click(screen.getByRole("button", { name: "Invia messaggio" }));
    expect(await screen.findByLabelText("Presentazione cliente")).toHaveTextContent("spaccato / " + bilocale.livelli[0].id + " / p1");
    expect(archivio.invoke).not.toHaveBeenCalled();
  });

  it.each([["progetto", "Progetto"], ["fatto", "Com'è oggi"]])("con ambito=%s una pianta senza varianti si apre su «%s»", async (ambito, nome) => {
    monta(<RenderPlanimetriaModifica />, `/azienda/planimetrie/p1/modifica?ambito=${ambito}`, "/azienda/planimetrie/:id/modifica");
    expect(await screen.findByRole("radio", { name: nome, checked: true })).toBeInTheDocument();
  });

  it("annulla i primi arredi nel disegno nuovo, nel 3D e nel documento salvato", async () => {
    archivio.creaPlanimetria.mockResolvedValue("nuova-1");
    const { container } = monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" />, "/n", "/n");
    fireEvent.change(screen.getByLabelText("Nome della pianta"), { target: { value: "Prova soggiorno" } });
    fireEvent.click(screen.getByRole("button", { name: "Scrivi le misure" }));
    fireEvent.change(screen.getByLabelText("Nome (facoltativo)"), { target: { value: "Soggiorno" } });
    fireEvent.change(screen.getByLabelText("Larghezza (m)"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Lunghezza (m)"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi la stanza" }));
    fireEvent.click(screen.getByRole("button", { name: /^Anteprima 3D$/ }));
    const arredi = screen.getByLabelText("Arredi visibili nel 3D");
    expect(arredi).toHaveTextContent("0");
    fireEvent.click(screen.getByRole("button", { name: "Chat del disegno" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Scrivi alla chat del disegno" }), { target: { value: "Arreda il soggiorno" } });
    fireEvent.click(screen.getByRole("button", { name: "Invia messaggio" }));
    fireEvent.click(await screen.findByRole("button", { name: "Applica alla pianta" }));
    expect(arredi).not.toHaveTextContent("0");
    fireEvent.click(await screen.findByRole("button", { name: "Annulla applicazione" }));
    expect(arredi).toHaveTextContent("0");
    expect(container.querySelectorAll('g[data-tipo="elemento"]')).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(archivio.creaPlanimetria).toHaveBeenCalledOnce());
    expect(archivio.creaPlanimetria.mock.calls[0][0].documento.livelli[0].fatto.elementi).toEqual([]);
    expect(await screen.findByRole("button", { name: "Modifica simultanea" })).toBeVisible();
  });

  it("confronta la proposta in 3D prima di applicarla e ripristina la pianta scartandola", async () => {
    monta(<RenderPlanimetriaModifica />, "/azienda/planimetrie/p1/modifica", "/azienda/planimetrie/:id/modifica");
    const apri3D = screen.getByRole("button", { name: /^Anteprima 3D$/ });
    fireEvent.click(apri3D);
    const pannello = within(screen.getByRole("region", { name: "Anteprima 3D affiancata" }));
    const locali = pannello.getByLabelText("Locali visibili nel 3D");
    expect(locali).toHaveTextContent("Soggiorno");
    expect(locali).not.toHaveTextContent("Lavanderia");
    fireEvent.click(screen.getByRole("button", { name: "Chat del disegno" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Scrivi alla chat del disegno" }), { target: { value: "Lavanderia 2,4 × 2,5 m" } });
    fireEvent.click(screen.getByRole("button", { name: "Invia messaggio" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Applica alla pianta" })).toBeEnabled());
    expect(locali).toHaveTextContent("Lavanderia");
    expect(pannello.getByText(/Proposta di Silvio/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
    const confronto = within(screen.getByRole("group", { name: "Confronta sulla pianta" }));
    fireEvent.click(confronto.getByRole("button", { name: "Prima" }));
    expect(locali).not.toHaveTextContent("Lavanderia");
    expect(pannello.getByText(/Prima della proposta/)).toBeInTheDocument();
    fireEvent.click(confronto.getByRole("button", { name: "Dopo" }));
    expect(locali).toHaveTextContent("Lavanderia");
    const divisore = screen.getByRole("separator", { name: "Ridimensiona la pianta 2D" });
    fireEvent.keyDown(divisore, { key: "ArrowLeft" });
    expect(divisore).toHaveAttribute("aria-valuenow", "50");
    fireEvent.keyDown(divisore, { key: "Enter" });
    const mostraPianta = pannello.getByRole("button", { name: "Mostra pianta 2D" });
    expect(mostraPianta).toHaveFocus();
    expect(document.getElementById(mostraPianta.getAttribute("aria-controls")!)).toBeEmptyDOMElement();
    expect(screen.queryByRole("group", { name: "Confronta sulla pianta" })).toBeNull();
    const confronto3D = within(pannello.getByRole("group", { name: "Confronta la proposta in 3D" }));
    fireEvent.click(confronto3D.getByRole("button", { name: "Prima" }));
    expect(locali).not.toHaveTextContent("Lavanderia");
    fireEvent.click(confronto3D.getByRole("button", { name: "Dopo" }));
    expect(locali).toHaveTextContent("Lavanderia");
    fireEvent.click(mostraPianta);
    expect(screen.getByRole("separator", { name: "Ridimensiona la pianta 2D" })).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByRole("group", { name: "Confronta sulla pianta" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Scarta" }));
    expect(locali).not.toHaveTextContent("Lavanderia");
    expect(archivio.salvaNuovaVersione).not.toHaveBeenCalled();
    fireEvent.click(pannello.getByRole("button", { name: "Nascondi pianta 2D" }));
    fireEvent.click(pannello.getByRole("button", { name: "Chiudi anteprima 3D" }));
    expect(apri3D).toHaveFocus();
    expect(screen.queryByRole("region", { name: "Anteprima 3D affiancata" })).toBeNull();
    expect(document.getElementById(mostraPianta.getAttribute("aria-controls")!)?.querySelector("svg")).toBeInTheDocument();
  });

  it("salva il riferimento DWG bloccato quando la ricostruzione parte dalla chat", async () => {
    const dwg = structuredClone(bilocale) as Planimetria;
    dwg.livelli[0].tavolaDwg = { riquadro: { x: 0, y: 0, larghezza: 800, altezza: 600 },
      layer: [{ nome: "MURI", linee: "M0 0l800 0", campiture: "" }] };
    const anteprima = new File(["demo"], "pianta.png", { type: "image/png" });
    const leggi = vi.spyOn(dwgLocale, "leggiTavolaDwg").mockResolvedValue({ file: anteprima,
      riferimento: { unita: 6, rettangolo: [0, 0, 8, 6], quote: [] } });
    const ricostruisci = vi.spyOn(dwgLocale, "ricostruisciModelloDwg").mockResolvedValue({ documento: dwg,
      piani: [{ origine: [0, 600], larghezza: 800, altezza: 600, allineamento: "primo" }] });
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL() { return "blob:tavola-dwg"; }
      static revokeObjectURL() {}
    });
    try {
      archivio.upload.mockResolvedValue({ error: null });
      archivio.salvaNuovaVersione.mockResolvedValue(4);
      monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Piano vuoto" indietro="/azienda/planimetrie/p1"
        iniziale={nuovaPlanimetria()} planimetriaId="p1" versioneAttesa={3} />, "/azienda/planimetrie/p1/modifica", "/azienda/planimetrie/:id/modifica");
      fireEvent.click(screen.getByRole("button", { name: "Chat del disegno" }));
      fireEvent.change(screen.getByLabelText("File per la planimetria"), { target: { files: [new File(["DWG"], "base.dwg")] } });
      fireEvent.click(await screen.findByRole("button", { name: "Ricostruisci il piano" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Applica alla pianta" })).toBeEnabled());
      expect(archivio.upload).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Applica alla pianta" }));
      await screen.findByTitle("Originale DWG bloccato");
      fireEvent.click(screen.getByRole("button", { name: "Salva" }));
      await waitFor(() => expect(archivio.salvaNuovaVersione).toHaveBeenCalledOnce());
      const salvato = archivio.salvaNuovaVersione.mock.calls[0][0].documento as Planimetria;
      expect(salvato.livelli[0].tavolaDwg).toEqual(dwg.livelli[0].tavolaDwg);
      expect(salvato.livelli[0].ricalco).toMatchObject({ bloccata: true, calibrata: true, x: 0, y: 600 });
      expect(salvato.livelli[0].riscontroScala).toEqual({ stato: "da_verificare" });
    } finally {
      leggi.mockRestore();
      ricostruisci.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("salva un riscontro documentale conservando i locali importati", async () => {
    const originale = structuredClone(bilocale) as Planimetria;
    originale.livelli[0].fatto.locali[0].nome = "Contorno da conservare";
    originale.letturaDocumento = {
      protocolloVerifica: 1, avvisiIniziali: [], superficiScritteMq: {},
      verifiche: [{ id: "riscontro", tipo: "nota", descrizione: "Confronto la quota stampata" }],
    };
    archivio.salvaNuovaVersione.mockResolvedValue(4);
    monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Bilocale" indietro="/azienda/planimetrie/p1"
      iniziale={originale} planimetriaId="p1" versioneAttesa={3} />, "/azienda/planimetrie/p1/modifica", "/azienda/planimetrie/:id/modifica");
    const controllo = within(screen.getByRole("region", { name: "Confronto la quota stampata" }));
    fireEvent.change(controllo.getByRole("textbox"), { target: { value: "Confrontata con il foglio originale." } });
    fireEvent.click(controllo.getByRole("button", { name: "Conferma" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(archivio.salvaNuovaVersione).toHaveBeenCalledOnce());
    const salvato = archivio.salvaNuovaVersione.mock.calls[0][0].documento as Planimetria;
    expect(salvato.livelli[0].fatto).toEqual(originale.livelli[0].fatto);
    expect(salvato.livelli[0].proposte).toEqual(originale.livelli[0].proposte);
    expect(salvato.letturaDocumento?.verifiche?.[0].conferma?.nota).toBe("Confrontata con il foglio originale.");
  });

  it("rivede una modifica dettata, scarta la prova e salva solo quella applicata", async () => {
    let riconoscitore: Riconoscitore | undefined;
    const registraRiconoscitore = (istanza: Riconoscitore) => { riconoscitore = istanza; };
    vi.stubGlobal("SpeechRecognition", class implements Riconoscitore {
      lang = "";
      continuous = false;
      interimResults = false;
      onresult: Riconoscitore["onresult"] = null;
      onend: Riconoscitore["onend"] = null;
      onerror: Riconoscitore["onerror"] = null;
      start() { registraRiconoscitore(this); }
      stop() { this.onend?.(); }
    });
    try {
      archivio.salvaNuovaVersione.mockResolvedValue(4);
      monta(<RenderPlanimetriaModifica />, "/azienda/planimetrie/p1/modifica", "/azienda/planimetrie/:id/modifica");
      fireEvent.click(screen.getByRole("button", { name: "Chat del disegno" }));
      const testo = screen.getByRole("textbox", { name: "Scrivi alla chat del disegno" });
      const salva = screen.getByRole("button", { name: "Salva" });
      fireEvent.click(screen.getByRole("button", { name: "Detta un comando" }));
      const frase = "Lavanderia prova due virgola quaranta per due virgola cinquanta";
      expect(riconoscitore?.lang).toBe("it-IT");
      act(() => {
        const risultato = Object.assign([{ transcript: frase }], { isFinal: true });
        riconoscitore?.onresult?.({ resultIndex: 0, results: [risultato] });
      });
      fireEvent.click(screen.getByRole("button", { name: "Termina dettatura" }));
      expect(testo).toHaveValue(frase);
      fireEvent.click(screen.getByRole("button", { name: "Invia messaggio" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Scarta" })).toBeEnabled());
      expect(salva).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Scarta" }));
      expect(salva).toBeDisabled();
      expect(archivio.salvaNuovaVersione).not.toHaveBeenCalled();

      fireEvent.change(testo, { target: { value: "Lavanderia 2,4 × 2,5 m" } });
      fireEvent.click(screen.getByRole("button", { name: "Invia messaggio" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Applica alla pianta" })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: "Applica alla pianta" }));
      fireEvent.click(salva);
      await waitFor(() => expect(archivio.salvaNuovaVersione).toHaveBeenCalledOnce());
      expect(archivio.salvaNuovaVersione.mock.calls[0][0].documento.livelli[0].fatto.locali.map((l: { nome: string }) => l.nome))
        .toContain("Lavanderia");
      expect(archivio.salvaNuovaVersione.mock.calls[0][0].documento.livelli[0].fatto.locali.map((l: { nome: string }) => l.nome))
        .not.toContain("Lavanderia prova");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("apre la versione corrente e, dopo una modifica, salva una versione nuova con la versione attesa", async () => {
    archivio.salvaNuovaVersione.mockResolvedValue(4);
    monta(<RenderPlanimetriaModifica />, "/azienda/planimetrie/p1/modifica", "/azienda/planimetrie/:id/modifica");
    expect(screen.getByText("Bilocale di esempio")).toBeTruthy();
    expect(screen.getAllByText("Camera").length).toBeGreaterThan(0);
    const salva = screen.getByRole("button", { name: /Salva/ }) as HTMLButtonElement;
    expect(salva.disabled).toBe(true);

    // una modifica: si rinomina la camera dal pannello
    fireEvent.click(vocePanello("Camera"));
    const nome = await screen.findByLabelText("Nome della stanza");
    fireEvent.change(nome, { target: { value: "Camera matrimoniale" } });
    fireEvent.blur(nome);
    await waitFor(() => expect(salva.disabled).toBe(false));

    fireEvent.click(salva);
    await waitFor(() => expect(archivio.salvaNuovaVersione).toHaveBeenCalled());
    const chiamata = archivio.salvaNuovaVersione.mock.calls[0][0];
    expect(chiamata).toMatchObject({ planimetriaId: "p1", versioneAttesa: 3, origine: "manuale" });
    expect(chiamata.documento.livelli[0].fatto.locali.map((l: { nome: string }) => l.nome)).toContain("Camera matrimoniale");
    await waitFor(() => expect(salva).toBeDisabled());
    expect(screen.queryByText("Scheda della pianta")).toBeNull();
    fireEvent.change(nome, { target: { value: "Studio" } });
    fireEvent.blur(nome);
    fireEvent.click(salva);
    await waitFor(() => expect(archivio.salvaNuovaVersione).toHaveBeenCalledTimes(2));
    expect(archivio.salvaNuovaVersione.mock.calls[1][0].versioneAttesa).toBe(4);
  });

  it("se qualcun altro ha salvato nel frattempo non sovrascrive e propone di ricaricare", async () => {
    const { messaggioErrorePlanimetria } = await import("@/lib/planimetrie/archivio");
    archivio.salvaNuovaVersione.mockRejectedValue(new Error(messaggioErrorePlanimetria({ code: "40001" })));
    monta(<RenderPlanimetriaModifica />, "/azienda/planimetrie/p1/modifica", "/azienda/planimetrie/:id/modifica");
    fireEvent.click(vocePanello("Camera"));
    const nome = await screen.findByLabelText("Nome della stanza");
    fireEvent.change(nome, { target: { value: "Studio" } });
    fireEvent.blur(nome);
    fireEvent.click(screen.getByRole("button", { name: /Salva/ }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/salvata da qualcun altro/);
    expect(screen.getByRole("button", { name: /Ricarica/ })).toBeTruthy();
    expect(screen.queryByText("Scheda della pianta")).toBeNull();
  });
});

describe("Nuova pianta", () => {
  it("mostra la sequenza di disegno e permette di arrivare subito al risultato o di interromperla", () => {
    vi.useFakeTimers();
    try {
      monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" />, "/n", "/n");
      fireEvent.click(screen.getByRole("button", { name: "Chat del disegno" }));
      const testo = screen.getByRole("textbox", { name: "Scrivi alla chat del disegno" });
      fireEvent.click(screen.getByRole("button", { name: "Prova cucina e ingresso" }));
      fireEvent.keyDown(testo, { key: "Enter" });
      expect(screen.getByRole("progressbar", { name: "Passaggi del disegno" })).toHaveAttribute("aria-valuenow", "1");
      act(() => vi.advanceTimersByTime(170));
      expect(screen.getByRole("progressbar", { name: "Passaggi del disegno" })).toHaveAttribute("aria-valuenow", "2");
      fireEvent.click(screen.getByRole("button", { name: "Interrompi risposta" }));
      act(() => vi.advanceTimersByTime(800));
      expect(screen.queryByRole("button", { name: "Applica alla pianta" })).toBeNull();
      fireEvent.change(testo, { target: { value: "Cucina 3,20 × 4,10 m\nIngresso 2 × 2,50 m a destra della cucina" } });
      fireEvent.keyDown(testo, { key: "Enter" });
      fireEvent.click(screen.getByRole("button", { name: "Vai al risultato" }));
      expect(screen.queryByRole("progressbar")).toBeNull();
      expect(screen.getByRole("button", { name: "Applica alla pianta" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Evidenzia Ingresso sulla tavola" })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("con movimento ridotto propone il risultato completo e localizza le misure con la tastiera", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      addEventListener() {},
      removeEventListener() {},
    }));
    try {
      monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" />, "/n", "/n");
      const toggle = screen.getByRole("button", { name: "Chat del disegno" });
      fireEvent.click(toggle);
      fireEvent.click(screen.getByRole("button", { name: "Prova cucina e ingresso" }));
      fireEvent.keyDown(screen.getByRole("textbox", { name: "Scrivi alla chat del disegno" }), { key: "Enter" });
      expect(screen.queryByRole("progressbar")).toBeNull();
      expect(screen.getByRole("button", { name: "Applica alla pianta" })).toBeEnabled();
      const cucina = screen.getByRole("button", { name: "Evidenzia Cucina sulla tavola" });
      fireEvent.click(cucina);
      expect(cucina).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(screen.getByRole("button", { name: "Chiudi chat del disegno" }));
      expect(toggle).toHaveFocus();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("confronta la proposta sulla stessa tavola e può annullarla dopo averla applicata", () => {
    vi.useFakeTimers();
    try {
      const { container } = monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" />, "/n", "/n");
      fireEvent.click(screen.getByRole("button", { name: "Chat del disegno" }));
      const chat = screen.getByRole("textbox", { name: "Scrivi alla chat del disegno" });
      fireEvent.change(chat, { target: { value: "Cucina 3,20 × 4,10 m" } });
      fireEvent.keyDown(chat, { key: "Enter" });
      act(() => vi.advanceTimersByTime(600));
      const confronto = within(screen.getByRole("group", { name: "Confronta sulla pianta" }));
      const contaLocali = () => container.querySelectorAll('svg[data-tipo="sfondo"] polygon[data-tipo="locale"]').length;
      expect(confronto.getByRole("button", { name: "Differenze" })).toHaveAttribute("aria-pressed", "true");
      expect(container.querySelector("[data-chat-differenze]")).toBeTruthy();
      expect(contaLocali()).toBe(1);
      fireEvent.click(confronto.getByRole("button", { name: "Prima" }));
      expect(contaLocali()).toBe(0);
      fireEvent.click(confronto.getByRole("button", { name: "Dopo" }));
      expect(contaLocali()).toBe(1);
      expect(container.querySelector("[data-chat-differenze]")).toBeNull();
      fireEvent.click(confronto.getByRole("button", { name: "Riproduci le modifiche" }));
      expect(container.querySelector("[data-chat-traccia]")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Applica alla pianta" }));
      expect(screen.getByRole("heading", { name: "Modifiche applicate · da salvare" })).toHaveFocus();
      expect(archivio.creaPlanimetria).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Annulla applicazione" }));
      expect(contaLocali()).toBe(0);
      expect(chat).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("distingue il pavimento comune dalle finiture proprie della stanza", async () => {
    const doc = { ...structuredClone(bilocale), materialiProgetto: { fatto: { pavimento: pavimentoDaCampione("rovere") } } };
    monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" iniziale={doc as never} />, "/n", "/n");
    fireEvent.click(vocePanello("Soggiorno"));
    expect(await screen.findByText("Pavimento comune del progetto")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Finitura pavimento" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Finitura pareti" })).toBeTruthy();
  });

  it("dopo l'arredo automatico una nuova stanza mostra i propri dettagli", async () => {
    monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" iniziale={bilocale as never} />, "/n", "/n");
    fireEvent.click(vocePanello("Soggiorno"));
    fireEvent.click(await screen.findByRole("button", { name: "Arreda con un clic" }));
    expect(screen.getByRole("button", { name: "Deseleziona (Esc)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stanza" }));
    fireEvent.click(screen.getByRole("button", { name: "Scrivi le misure" }));
    fireEvent.change(screen.getByLabelText("Nome (facoltativo)"), { target: { value: "Nuova stanza QA" } });
    fireEvent.change(screen.getByLabelText("Larghezza (m)"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Lunghezza (m)"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi la stanza" }));
    expect((await screen.findByLabelText("Nome della stanza") as HTMLInputElement).value).toBe("Nuova stanza QA");
    expect(screen.queryByRole("button", { name: "Deseleziona (Esc)" })).toBeNull();
  });

  it("Indietro lascia aperto il disegno quando si annulla l'uscita con modifiche non salvate", async () => {
    const conferma = vi.spyOn(window, "confirm").mockReturnValue(false);
    monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" iniziale={bilocale as never} />, "/n", "/n");
    fireEvent.click(screen.getByRole("link", { name: "Indietro" }));
    expect(conferma).toHaveBeenCalledOnce();
    expect(screen.getByText("Disegna una pianta")).toBeTruthy();
    conferma.mockRestore();
  });

  it("disegno: senza nome non si salva; col nome si crea e si resta nell’editor", async () => {
    archivio.creaPlanimetria.mockResolvedValue("nuova-1");
    monta(
      <EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" iniziale={bilocale as never} />,
      "/n",
      "/n",
    );
    const salva = screen.getByRole("button", { name: /Salva/ }) as HTMLButtonElement;
    expect(salva.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Nome della pianta"), { target: { value: "Casa Bianchi" } });
    expect(salva.disabled).toBe(false);
    fireEvent.click(salva);
    await waitFor(() => expect(archivio.creaPlanimetria).toHaveBeenCalled());
    expect(archivio.creaPlanimetria.mock.calls[0][0]).toMatchObject({ companyId: "azienda-1", titolo: "Casa Bianchi", origine: "manuale" });
    await restaNellEditor("Casa Bianchi", "nuova-1");
    expect(screen.getByText("Versione salvata")).toBeInTheDocument();
    expect(salva).toBeDisabled();
    expect(screen.getByRole("link", { name: "Indietro" }).getAttribute("href")).toContain("/azienda/planimetrie/nuova-1");
  });

  it("dopo il primo salvataggio la guida resta aperta e «Salva» scrive la versione 2 della stessa pianta", async () => {
    archivio.creaPlanimetria.mockResolvedValue("nuova-1");
    archivio.salvaNuovaVersione.mockResolvedValue(2);
    const { container } = monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" />, "/n", "/n");
    const guida = () => within(screen.getByRole("group", { name: "Guida al disegno" }));
    const stanza = (nome: string, apri: HTMLElement) => {
      fireEvent.click(apri);
      fireEvent.change(screen.getByLabelText("Nome (facoltativo)"), { target: { value: nome } });
      fireEvent.change(screen.getByLabelText("Larghezza (m)"), { target: { value: "4" } });
      fireEvent.change(screen.getByLabelText("Lunghezza (m)"), { target: { value: "3" } });
      fireEvent.click(screen.getByRole("button", { name: "Aggiungi la stanza" }));
    };
    fireEvent.change(screen.getByLabelText("Nome della pianta"), { target: { value: "Casa Bianchi" } });
    stanza("Cucina", screen.getByRole("button", { name: "Scrivi le misure" }));
    const pannello = () => container.querySelectorAll("aside").length;
    const [svg, pannelli] = [container.querySelector('svg[data-tipo="sfondo"]'), pannello()];
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await restaNellEditor("Casa Bianchi", "nuova-1");
    // Stesso editor, non uno nuovo aperto al suo posto.
    expect(container.querySelector('svg[data-tipo="sfondo"]')).toBe(svg);
    expect(pannello()).toBe(pannelli);
    stanza("Bagno", guida().getByRole("button", { name: "Stanza" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(archivio.salvaNuovaVersione).toHaveBeenCalledOnce());
    expect(archivio.salvaNuovaVersione.mock.calls[0][0]).toMatchObject({ planimetriaId: "nuova-1", versioneAttesa: 1, origine: "manuale" });
    expect(archivio.salvaNuovaVersione.mock.calls[0][0].documento.livelli[0].fatto.locali.map((l: { nome: string }) => l.nome)).toEqual(["Cucina", "Bagno"]);
    expect(archivio.creaPlanimetria).toHaveBeenCalledOnce();
  });

  it("descrizione: la pianta dell'AI si apre nell'editor e si salva con l'origine dell'AI", async () => {
    archivio.invoke.mockResolvedValue({
      data: {
        success: true,
        planimetria: bilocale,
        origine_versione: "ai_testo",
        generazione: { ingresso: "descrizione", scala: null, avvisi: ["Controlla le misure del bagno."], sorgente_path: null, sfondo_dxf: null, superfici_scritte: {} },
      },
      error: null,
    });
    archivio.creaPlanimetria.mockResolvedValue("nuova-2");
    monta(<RenderPlanimetriaNuova />, "/azienda/planimetrie/nuova?da=testo", "/azienda/planimetrie/nuova");
    fireEvent.change(screen.getByLabelText("Com'è la casa?"), { target: { value: "Bilocale di 50 mq con bagno e camera" } });
    fireEvent.click(screen.getByRole("button", { name: /Ricava la pianta/ }));
    expect(await screen.findByText(/Editor · Da una descrizione/)).toBeTruthy();
    expect(screen.getByRole("heading", {name:"Nuova planimetria"})).toBeTruthy();
    expect(archivio.invoke).toHaveBeenCalledWith("planimetria-genera", { body: expect.objectContaining({ company_id: "azienda-1", ingresso: "descrizione" }) });
    expect(screen.getByText("Controlla le misure del bagno.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Salva/ }));
    await waitFor(() => expect(archivio.creaPlanimetria).toHaveBeenCalled());
    expect(archivio.creaPlanimetria.mock.calls[0][0]).toMatchObject({ titolo: "Bilocale di esempio", origine: "ai_testo" });
  });

  it("dal sopralluogo: le misure dettate vanno all'AI come «rilievo» e la pianta si apre nell'editor", async () => {
    archivio.invoke.mockResolvedValue({
      data: {
        success: true,
        planimetria: bilocale,
        origine_versione: "sopralluogo",
        generazione: { ingresso: "rilievo", scala: { metodo: "in_metri", cm_per_unita: 1, da_confermare: false }, avvisi: [], sorgente_path: null, sfondo_dxf: null, superfici_scritte: {} },
      },
      error: null,
    });
    monta(<RenderPlanimetriaNuova />, "/azienda/planimetrie/nuova?da=sopralluogo", "/azienda/planimetrie/nuova");
    expect(screen.getByRole("link",{name:/Un sopralluogo/})).toHaveAttribute("aria-current","page");
    fireEvent.change(screen.getByLabelText("Le misure, stanza per stanza"), { target: { value: "Cucina 3,20 per 4,10\nBagno 2,10 x 2,40" } });
    fireEvent.click(screen.getByRole("button", { name: /Ricava la pianta/ }));
    expect(await screen.findByText(/Editor · Dal sopralluogo/)).toBeTruthy();
    expect(archivio.invoke).toHaveBeenCalledWith("planimetria-genera", { body: expect.objectContaining({ ingresso: "rilievo", testo: "Cucina 3,20 per 4,10\nBagno 2,10 x 2,40" }) });
  });

  it("crediti finiti: frase semplice e «Disegnala a mano»", async () => {
    const risposta = new Response(JSON.stringify({ success: false, codice: "crediti", messaggio: "Crediti AI esauriti" }), { status: 402 });
    archivio.invoke.mockResolvedValue({ data: null, error: Object.assign(new Error("non-2xx"), { context: risposta }) });
    monta(<RenderPlanimetriaNuova />, "/azienda/planimetrie/nuova?da=testo", "/azienda/planimetrie/nuova");
    fireEvent.change(screen.getByLabelText("Com'è la casa?"), { target: { value: "Trilocale di 75 mq" } });
    fireEvent.click(screen.getByRole("button", { name: /Ricava la pianta/ }));
    const avviso = await screen.findByRole("alert");
    expect(avviso.textContent).toMatch(/crediti AI sono finiti/);
    expect(screen.getByRole("link", { name: /Disegnala a mano/ })).toBeTruthy();
  });
});


it("salvataggio pianta: una sola creazione, nome bloccato e disegno libero finché risponde", async () => {
  let finish!: (id: string) => void;
  archivio.salvaNuovaVersione.mockResolvedValue(2);
  archivio.creaPlanimetria.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
  monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" iniziale={bilocale as never} />, "/n", "/n");
  fireEvent.change(screen.getByLabelText("Nome della pianta"), { target: { value: "Pianta demo" } });
  const salva = screen.getByRole("button", { name: "Salva" });
  act(() => { fireEvent.click(salva); fireEvent.click(salva); });
  await waitFor(() => expect(archivio.creaPlanimetria).toHaveBeenCalledTimes(1));
  expect(screen.getByLabelText("Nome della pianta")).toBeDisabled();
  // Si continua a disegnare: ciò che si aggiunge intanto resta da salvare e va nella versione 2.
  fireEvent.click(vocePanello("Camera"));
  const nome = screen.getByLabelText("Nome della stanza");
  fireEvent.change(nome, { target: { value: "Camera ospiti" } });
  fireEvent.blur(nome);
  await act(async () => finish("nuova-protetta"));
  await restaNellEditor("Pianta demo", "nuova-protetta");
  expect(screen.getByText("Modifiche da salvare")).toBeInTheDocument();
  expect(screen.getByLabelText("Nome della stanza")).toHaveValue("Camera ospiti");
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(archivio.salvaNuovaVersione).toHaveBeenCalledOnce());
  const seconda = archivio.salvaNuovaVersione.mock.calls[0][0];
  expect(seconda).toMatchObject({ planimetriaId: "nuova-protetta", versioneAttesa: 1 });
  expect(seconda.documento.livelli[0].fatto.locali.map((l: { nome: string }) => l.nome)).toContain("Camera ospiti");
  expect(archivio.creaPlanimetria).toHaveBeenCalledTimes(1);
});

it("mentre il documento si rilegge non si salva, e mentre si salva non si rilegge", async () => {
  let finish!: (id: string) => void;
  archivio.creaPlanimetria.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
  const Pagina = () => {
    const [attesa, setAttesa] = useState<string | undefined>("Rilettura in corso…");
    return <><button onClick={() => setAttesa(undefined)}>Lettura finita</button>
      <EditorConSalvataggio companyId="azienda-1" titoloPagina="Nuova planimetria" titoloProposto="Casa" iniziale={bilocale as never} bloccoSalvataggio={attesa} sopra={<button>Rileggi</button>} /></>;
  };
  monta(<Pagina />, "/n", "/n");
  const salva = screen.getByRole("button", { name: "Salva" });
  expect(salva).toBeDisabled();
  expect(salva).toHaveAttribute("title", "Rilettura in corso…");
  fireEvent.click(screen.getByRole("button", { name: "Lettura finita" }));
  expect(screen.getByRole("button", { name: "Rileggi" })).toBeEnabled();
  fireEvent.click(salva);
  await waitFor(() => expect(archivio.creaPlanimetria).toHaveBeenCalledOnce());
  expect(screen.getByRole("button", { name: "Rileggi" })).toBeDisabled();
  await act(async () => finish("nuova-3"));
  await restaNellEditor("Casa", "nuova-3");
  expect(screen.queryByRole("button", { name: "Rileggi" })).toBeNull();
});

it("a schermo intero Esc serve prima al disegno, e solo dopo riduce la finestra", async () => {
  monta(<RenderPlanimetriaModifica />, "/azienda/planimetrie/p1/modifica", "/azienda/planimetrie/:id/modifica");
  const esc = async () => { await act(async () => { fireEvent.keyDown(window, { key: "Escape", cancelable: true }); await new Promise(r => setTimeout(r, 5)); }); };
  const intero = () => screen.queryByRole("button", { name: "Esci da schermo intero" });
  expect(intero()).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Ritocca pareti" }));
  fireEvent.click(screen.getByRole("button", { name: "Parete" }));
  fireEvent.click(screen.getByRole("button", { name: "Posizione precisa" }));
  fireEvent.change(screen.getByLabelText("X (m)"), { target: { value: "20" } });
  fireEvent.change(screen.getByLabelText("Y (m)"), { target: { value: "20" } });
  fireEvent.click(screen.getByRole("button", { name: "Posa punto" }));
  fireEvent.click(screen.getByRole("button", { name: "Ritocca pareti" })); // richiude il gruppo di comandi
  const lunghezza = () => screen.queryByLabelText("Lunghezza parete (m)");
  expect(lunghezza()).toBeEnabled();
  await esc(); // la parete in corso
  expect(lunghezza()).toBeDisabled();
  expect(intero()).toBeInTheDocument();
  await esc(); // lo strumento
  expect(lunghezza()).toBeNull();
  expect(intero()).toBeInTheDocument();
  fireEvent.click(vocePanello("Camera"));
  await esc(); // la selezione
  expect(screen.queryByLabelText("Nome della stanza")).toBeNull();
  expect(intero()).toBeInTheDocument();
  await esc();
  expect(intero()).toBeNull();
});

it("salvataggio pianta: errore e retry conservano nome e disegno", async () => {
  archivio.creaPlanimetria.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("nuova-retry");
  monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Disegna una pianta" indietro="/x" iniziale={bilocale as never} />, "/n", "/n");
  fireEvent.change(screen.getByLabelText("Nome della pianta"), { target: { value: "Pianta da conservare" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(screen.getByLabelText("Nome della pianta")).toBeEnabled());
  expect(screen.getByLabelText("Nome della pianta")).toHaveValue("Pianta da conservare");
  expect(screen.getByRole("button", { name: "Stanza" })).toBeInTheDocument();
  expect(screen.queryByText("Scheda della pianta")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await restaNellEditor("Pianta da conservare", "nuova-retry");
  expect(archivio.creaPlanimetria).toHaveBeenCalledTimes(2);
  const [prima, seconda] = archivio.creaPlanimetria.mock.calls;
  expect(seconda[0].documento).toEqual(prima[0].documento);
});

it("filtra le reti sulla tela, distingue il circuito cucina e mostra la sezione indicativa", async () => {
  const doc = structuredClone(bilocale) as Planimetria;
  const piano = doc.livelli[0];
  const simbolo = (id: string, tipo: string, x: number): Planimetria["livelli"][number]["fatto"]["elementi"][number] => ({
    id, tipo, posizione: { x, y: 200 }, larghezza: 20, profondita: 20, rotazione: 0, origine: "rilevata", stato: "nuovo",
  });
  piano.proposte = [{ ...piano.fatto, id: "impianti-collaudo", nome: "Progetto impianti", elementi: [
    simbolo("qa", "quadro_elettrico", 100), simbolo("ca", "cucina", 300), simbolo("coll", "collettore", 150),
  ] }];
  const { container } = monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Impianti" indietro="/x"
    iniziale={doc} propostaIniziale="impianti-collaudo" />, "/n", "/n");
  fireEvent.click(screen.getByRole("button", { name: "Impianti" }));
  fireEvent.click(screen.getByRole("button", { name: "Percorsi impianti" }));
  const pannello = within(screen.getByRole("complementary", { name: "Percorsi impianti" }));
  const idSullaTela = () => Array.from(container.querySelectorAll('[data-tipo="tratto-impianto"]'), p => p.getAttribute("data-id"));
  expect(idSullaTela()).toHaveLength(5);
  expect(idSullaTela().every(id => id?.startsWith("elettrica:"))).toBe(true);
  fireEvent.change(container.querySelector('option[value="elettrica:qa:ca:induzione"]')!.parentElement!, { target: { value: "elettrica:qa:ca:induzione" } });
  expect(pannello.getByText(/Sezione indicativa 6 mm²/)).toBeVisible();
  fireEvent.change(container.querySelector('option[value="acqua"]')!.parentElement!, { target: { value: "acqua" } });
  expect(idSullaTela()).toEqual(["acqua:coll:ca"]);
});

it("l'autosalvataggio conserva le modifiche fatte durante la richiesta e l'annulla ritorna al documento salvato", async () => {
  vi.useFakeTimers();
  let completa!: (v: number) => void;
  archivio.salvaNuovaVersione.mockImplementationOnce(() => new Promise<number>(resolve => { completa = resolve; })).mockResolvedValueOnce(5);
  try {
    monta(<RenderPlanimetriaModifica />, "/azienda/planimetrie/p1/modifica", "/azienda/planimetrie/:id/modifica");
    fireEvent.click(vocePanello("Camera"));
    const nome = screen.getByLabelText("Nome della stanza");
    const rinomina = (valore: string) => { fireEvent.change(nome, { target: { value: valore } }); fireEvent.blur(nome); };
    const salva = screen.getByRole("button", { name: "Salva" });
    rinomina("Camera grande");
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(salva).toBeDisabled();
    rinomina("Camera grande");
    await act(async () => { vi.advanceTimersByTime(60000); });
    expect(archivio.salvaNuovaVersione).toHaveBeenCalledTimes(1);
    rinomina("Camera ospiti");
    await act(async () => completa(4));
    expect(salva).toBeEnabled();
    await act(async () => { fireEvent.click(salva); });
    expect(archivio.salvaNuovaVersione.mock.calls[1][0]).toMatchObject({ versioneAttesa: 4 });
    expect(archivio.salvaNuovaVersione.mock.calls[1][0].documento.livelli[0].fatto.locali.map((l: {nome: string}) => l.nome)).toContain("Camera ospiti");
    expect(salva).toBeDisabled();
  } finally { vi.useRealTimers(); }
});

it("la rilettura dopo autosalvataggio non rimonta l’editor se il muro del collegamento ha cambiato id", async () => {
  vi.useFakeTimers();
  let completa!: (versione: number) => void;
  let rileggi!: () => void;
  function Pagina() {
    [, rileggi] = useReducer((n: number) => n + 1, 0);
    return <RenderPlanimetriaModifica />;
  }
  archivio.salvaNuovaVersione.mockImplementationOnce(() => new Promise<number>(resolve => { completa = resolve; }));
  try {
    const doc = structuredClone(bilocale) as Planimetria;
    const muro = doc.livelli[0].fatto.muri[0];
    monta(<Pagina />, `/azienda/planimetrie/p1/modifica?ambito=fatto&muro=${muro.id}`, "/azienda/planimetrie/:id/modifica");
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(vocePanello("Camera"));
    const nome = screen.getByLabelText("Nome della stanza");
    const rinomina = (valore: string) => { fireEvent.change(nome, { target: { value: valore } }); fireEvent.blur(nome); };
    rinomina("Camera grande");
    await act(async () => { vi.advanceTimersByTime(60000); });
    expect(archivio.salvaNuovaVersione).toHaveBeenCalledTimes(1);
    rinomina("Camera ospiti");
    await act(async () => completa(4));
    act(() => {
      const fatto = doc.livelli[0].fatto;
      for (const a of fatto.aperture) if (a.muroId === muro.id) a.muroId = "tratto-rinominato";
      muro.id = "tratto-rinominato";
      archivio.documentoDopoRilettura = doc;
      rileggi();
    });
    expect(screen.getByRole("button", { name: "Salva" })).toBeEnabled();
    expect(screen.getByLabelText("Nome della stanza")).toHaveValue("Camera ospiti");
  } finally { vi.useRealTimers(); }
});

it("ricorda la modalità del progetto e rispetta un collegamento esplicito allo stato di fatto", () => {
  const apri = (query = "") => monta(<RenderPlanimetriaModifica />, "/azienda/planimetrie/p1/modifica" + query, "/azienda/planimetrie/:id/modifica");
  const prima = apri();
  fireEvent.click(screen.getByRole("radio", { name: "Progetto" }));
  prima.unmount();
  const seconda = apri();
  expect(screen.getByRole("radio", { name: "Progetto" })).toHaveAttribute("aria-checked", "true");
  seconda.unmount();
  apri("?ambito=fatto");
  expect(screen.getByRole("radio", { name: "Com'è oggi" })).toHaveAttribute("aria-checked", "true");
});

it("segnala una seconda scheda e ferma il salvataggio quando l'altra scrive una versione più recente", async () => {
  const canale = new BroadcastChannel("planimetria-editor:azienda-1:p1");
  try {
    monta(<RenderPlanimetriaModifica />, "/azienda/planimetrie/p1/modifica", "/azienda/planimetrie/:id/modifica");
    canale.postMessage({ tipo: "aperta", scheda: "seconda", versione: 3 });
    expect(await screen.findByText(/Questo progetto è aperto in un’altra scheda/)).toBeInTheDocument();
    canale.postMessage({ tipo: "salvata", scheda: "seconda", versione: 4 });
    expect(await screen.findByRole("alert")).toHaveTextContent("salvata da qualcun altro");
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  } finally { canale.close(); }
});

it("carica, modifica e ripristina un tracciato elettrico salvato prima dei circuiti dedicati", async () => {
  const doc = structuredClone(bilocale) as Planimetria;
  const piano = doc.livelli[0];
  const simbolo = (id: string, tipo: string, x: number): Planimetria["livelli"][number]["fatto"]["elementi"][number] => ({
    id, tipo, posizione: { x, y: 200 }, larghezza: 20, profondita: 20, rotazione: 0, origine: "rilevata", stato: "nuovo",
  });
  piano.proposte = [{ ...piano.fatto, id: "tracciati-legacy", nome: "Progetto impianti",
    elementi: [simbolo("q", "quadro_elettrico", 100), simbolo("l", "lavatrice", 400)],
    tracciatiImpianti: [{ linea: "elettrica", daId: "q", aId: "l", vertici: [{ x: 100, y: 1000 }, { x: 400, y: 1000 }] }],
  }];
  archivio.salvaNuovaVersione.mockResolvedValue(4);
  const { container } = monta(<EditorConSalvataggio companyId="azienda-1" titoloPagina="Impianti" indietro="/x"
    iniziale={doc} propostaIniziale="tracciati-legacy" planimetriaId="p1" versioneAttesa={3} />, "/n", "/n");
  fireEvent.click(screen.getByRole("button", { name: "Impianti" }));
  fireEvent.click(screen.getByRole("button", { name: "Percorsi impianti" }));
  const pannello = within(screen.getByRole("complementary", { name: "Percorsi impianti" }));
  fireEvent.change(container.querySelector('option[value="elettrica:q:l:lavatrice"]')!.parentElement!, { target: { value: "elettrica:q:l:lavatrice" } });
  expect(pannello.getByLabelText("Lunghezza del tratto")).toHaveTextContent("21,2 m");
  expect(pannello.queryByText("Tratti da ricollegare")).not.toBeInTheDocument();
  fireEvent.click(pannello.getByRole("button", { name: "Ripristina stima" }));
  expect(pannello.getByLabelText("Lunghezza del tratto")).toHaveTextContent("5,2 m");

  // Tornando indietro riappare il tracciato originale. Salvarne la modifica deve sostituire la chiave precedente.
  fireEvent.keyDown(window, { key: "z", ctrlKey: true });
  fireEvent.click(pannello.getByRole("button", { name: "Modifica percorso" }));
  fireEvent.click(pannello.getByRole("button", { name: "Azzera punti" }));
  fireEvent.click(pannello.getByRole("button", { name: "Applica tracciato" }));
  fireEvent.click(screen.getByRole("button", { name: /^Salva$/ }));
  await waitFor(() => expect(archivio.salvaNuovaVersione).toHaveBeenCalledOnce());
  const salvata = archivio.salvaNuovaVersione.mock.calls[0][0].documento as Planimetria;
  expect(salvata.livelli[0].proposte[0].tracciatiImpianti).toEqual([
    { linea: "elettrica", daId: "q", aId: "l", circuito: "lavatrice", vertici: [] },
  ]);
});

it("da Bagno alle misure e al salvataggio con proposta e commessa",async()=>{
  archivio.creaPlanimetria.mockResolvedValue("nuova-1");
  monta(<RenderPlanimetriaNuova />, "/azienda/planimetrie/nuova?commessa=ordine1&titolo=Casa", "/azienda/planimetrie/nuova");
  fireEvent.click(screen.getByRole("button",{name:"Bagno"}));
  fireEvent.click(screen.getByText("Confronta fino a tre pavimenti",{exact:false}));
  fireEvent.click(screen.getByLabelText("Parquet rovere naturale"));
  fireEvent.click(screen.getByText("Parti da due misure"));
  expect(screen.getByLabelText("Che stanza è")).toHaveValue("bagno");
  fireEvent.change(screen.getByLabelText("Larghezza (m)"),{target:{value:"2,5"}});
  fireEvent.change(screen.getByLabelText("Lunghezza (m)"),{target:{value:"4"}});
  fireEvent.click(screen.getByText("Aggiungi la stanza"));
  expect(await screen.findByLabelText("Nome della pianta")).toHaveValue("Casa");
  fireEvent.click(screen.getByRole("button",{name:"Salva"}));
  await waitFor(()=>expect(archivio.creaPlanimetria).toHaveBeenCalledOnce());
  const dati=archivio.creaPlanimetria.mock.calls[0][0];
  expect(dati.documento.livelli[0].fatto.locali[0].destinazione).toBe("bagno");
  expect(dati.documento.livelli[0].proposte[0].nome).toBe("Parquet rovere naturale");
  expect(JSON.stringify(dati)).toContain("ordine1");
  expect(archivio.invoke).not.toHaveBeenCalled();
});
