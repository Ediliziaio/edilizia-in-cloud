import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EsportaPiantaDialog } from "@/components/planimetrie/EsportaPiantaDialog";
import Hub from "@/pages/azienda/RenderPlanimetrieHub";
import { leggiProgettoModificabile, serializzaProgettoModificabile } from "@/lib/planimetrie/progettoModificabile";
import { documentoValido } from "@/lib/planimetrie/archivio";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";

const mock = vi.hoisted(() => ({ rpc: vi.fn(), error: vi.fn(), success: vi.fn(), solaLettura: false }));
vi.mock("sonner", () => ({ toast: { error: mock.error, success: mock.success } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "utente" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: mock.solaLettura, canViewPreventivi: true, canEditPreventivi: true }) }));
vi.mock("@/hooks/useBranding", () => ({ useBranding: () => ({ branding: null as null }) }));
vi.mock("@/components/render/RenderCreditsWidget", () => ({ RenderCreditsWidget: () => null as null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));
vi.mock("@tanstack/react-query", async importOriginal => ({
  ...await importOriginal<typeof import("@tanstack/react-query")>(),
  useQuery: () => ({ data: [] as unknown[] }),
}));
vi.mock("@/lib/planimetrie/archivio", async importOriginal => {
  const originale = await importOriginal<typeof import("@/lib/planimetrie/archivio")>();
  return { ...originale, useCreaPlanimetria: () => ({ mutateAsync: originale.creaPlanimetria }), useElencoPlanimetrie: () => ({ data: [] as unknown[] }) };
});

function Destinazione() {
  const { pathname, search } = useLocation();
  return <output>{pathname}{search}</output>;
}
function apriArchivio() {
  return render(<MemoryRouter initialEntries={["/azienda/planimetrie"]}><Routes>
    <Route path="/azienda/planimetrie" element={<Hub/>}/>
    <Route path="/azienda/planimetrie/:id" element={<Destinazione/>}/>
  </Routes></MemoryRouter>);
}
function fileJson(testo: string) {
  const file = new File([testo], "pianta.json", { type: "application/json" });
  // File.text() è nativo nel browser; JSDOM espone solo FileReader.
  if (!file.text) Object.defineProperty(file, "text", { value: async () => testo });
  return file;
}
function leggiBlob(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsText(blob);
  });
}
beforeEach(() => { vi.clearAllMocks(); mock.solaLettura = false; });
afterEach(async () => {
  cleanup();
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("scambio del progetto modificabile", () => {
  it("scarica l'intero progetto e lo riapre come nuova pianta tramite l'archivio, anche con rilievo preliminare", async () => {
    const doc = documentoValido(process.env.TEST_PLANIMETRIA_JSON
      ? JSON.parse(readFileSync(process.env.TEST_PLANIMETRIA_JSON, "utf8"))
      : structuredClone(trilocale));
    if (!process.env.TEST_PLANIMETRIA_JSON) doc.livelli[0].riscontroScala = { stato: "da_verificare" };
    const titolo = doc.titolo!;
    const download = vi.fn((_blob: Blob) => "blob:pianta");
    vi.stubGlobal("URL", class extends URL { static createObjectURL = download; static revokeObjectURL() {} });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toMatch(/\.planimetria\.json$/);
    });
    mock.rpc.mockResolvedValue({ data: "nuova-pianta", error: null as null });
    const dialogo = render(<EsportaPiantaDialog aperto onChiudi={() => undefined} documento={doc} titolo={titolo} versione={1} livelloId={doc.livelli[0].id} haProgetto/>);
    fireEvent.click(screen.getByText("Progetto modificabile"));
    fireEvent.click(screen.getByRole("button", { name: "Scarica progetto modificabile" }));
    expect(click).toHaveBeenCalledOnce();
    const testo = await leggiBlob(download.mock.calls[0][0]);
    expect(JSON.parse(testo)).toEqual(doc);
    dialogo.unmount();
    apriArchivio();
    const input = screen.getByLabelText("File del progetto modificabile");
    const scegli = vi.spyOn(input, "click");
    fireEvent.click(screen.getByRole("button", { name: "Importa progetto" }));
    expect(scegli).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { files: [fileJson(testo)] } });
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith("planimetria_crea", expect.objectContaining({
      p_company_id: "azienda", p_origine: "importazione", p_titolo: titolo, p_documento: doc,
      p_order_id: null, p_quote_id: null, p_contact_id: null,
    })));
    const destinazione = await screen.findByRole("status");
    expect(destinazione).toHaveTextContent("/azienda/planimetrie/nuova-pianta");
    expect(decodeURIComponent(destinazione.textContent!)).toContain(`ambito=progetto:${doc.livelli[0].proposte[0].id}`);
  });

  it("ripete la scelta dopo JSON o geometria non validi, senza creare versioni", async () => {
    apriArchivio();
    const input = screen.getByLabelText("File del progetto modificabile");
    for (const [indice, file] of ["<xml/>", '{"schema":15}'].entries()) {
      fireEvent.change(input, { target: { files: [fileJson(file)] } });
      await waitFor(() => expect(mock.error).toHaveBeenCalledTimes(indice + 1));
    }
    expect(mock.rpc).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Importa progetto" })).toBeEnabled();
  });

  it("nasconde l'importazione in sola lettura", () => {
    mock.solaLettura = true;
    apriArchivio();
    expect(screen.queryByRole("button", { name: "Importa progetto" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("File del progetto modificabile")).not.toBeInTheDocument();
  });

  it("preserva tavole della stessa azienda e segnala riferimenti da ricollegare e prezzi riservati", () => {
    const doc = documentoValido(structuredClone(trilocale));
    doc.vendite = { A: { prezzoMq: 1800 } };
    doc.livelli[0].proposte[0].prezziLavorazioni = { muro: { importo: 90, unita: "m²", tariffa: "P01", fonte: "Listino" } };
    doc.livelli[0].ricalco = { percorso: "azienda/ricalco/tavola.jpg", x: 0, y: 0, larghezzaCm: 150, proporzione: 1, opacita: 0.75, calibrata: false };
    doc.livelli[0].letturaAssistita = { percorso: "azienda/ricalco/tavola.jpg", elementi: [] };
    doc.letturaDocumento = { avvisiIniziali: [], superficiScritteMq: {}, sorgente: { nome: "Rilievo", percorso: "azienda/ricalco/tavola.jpg" } };
    doc.urbanistica = {
      comune: "", regione: "", codiceIstat: "", indirizzo: "", foglio: "", particella: "", zona: "",
      fonteZona: "", riferimentoZona: "", attiDiscordanti: false, valutazioni: [], regole: [],
      fonti: [{ id: "rilievo", ente: "Comune", titolo: "Tavola", tipo: "tavola", acquisitaIl: "2026-11-01",
        stato: "da_verificare", allegato: { nome: "tavola.pdf", percorso: "azienda/urbanistica/vecchia/tavola.pdf" } }],
    };
    const pieno = serializzaProgettoModificabile(doc, "Rilievo", true);
    expect(leggiProgettoModificabile(pieno, "azienda", true).documento).toEqual({ ...doc, titolo: "Rilievo" });
    const altro = leggiProgettoModificabile(pieno, "altra", false);
    expect(altro.tavoleDaRicollegare).toBe(1);
    expect(altro.allegatiUrbanistici).toBe(1);
    expect(altro.documento.letturaDocumento?.sorgente).toBeUndefined();
    expect(altro.prezziEsclusi).toBe(true);
    expect(altro.documento.livelli[0].ricalco).toBeUndefined();
    expect(altro.documento.livelli[0].letturaAssistita).toBeUndefined();
    expect(altro.documento.livelli[0].riscontroScala?.stato).toBe("da_verificare");
    expect(altro.documento.vendite).toBeUndefined();
    expect(altro.documento.livelli[0].proposte[0].prezziLavorazioni).toBeUndefined();
    expect(JSON.parse(serializzaProgettoModificabile(doc, "Rilievo", false)).vendite).toBeUndefined();
    expect(doc.vendite.A.prezzoMq).toBe(1800);
  });
});
