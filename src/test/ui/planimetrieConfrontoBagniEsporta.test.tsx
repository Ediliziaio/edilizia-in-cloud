import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { PDFDocument, PDFPage } from "pdf-lib";
import { EsportaPiantaDialog } from "@/components/planimetrie/EsportaPiantaDialog";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";

const mock = vi.hoisted(() => ({ fotogramma: vi.fn(), listini: vi.fn(), scarica: vi.fn(), file: vi.fn(), query: vi.fn() }));
vi.mock("@/components/planimetrie/tred/fotogramma", () => ({ catturaVistaProgetto: mock.fotogramma }));
vi.mock("@/lib/planimetrie/fontiPrezzi", () => ({ caricaFontiPrezzi: mock.listini }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewPreventivi: false }) }));
vi.mock("@/hooks/useBranding", () => ({ useBranding: () => ({ branding: null as null }) }));
vi.mock("@/lib/planimetrie/archivio", () => ({ useSalvaVersionePlanimetria: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: (opzioni: { queryKey: string[]; enabled: boolean }) => { mock.query(opzioni); return { data: null as null }; } }));
vi.mock("@/lib/planimetrie/collegamenti", () => ({ datiCartiglioDaCollegamenti: async () => ({}) }));
vi.mock("@/components/shared/CampoIndirizzo", () => ({ CampoIndirizzo: () => <input aria-label="Indirizzo del cantiere"/> }));

function documento() {
  const d = structuredClone(bilocale) as unknown as Planimetria;
  const piano = d.livelli[0];
  const variante = (id: string, nome: string) => ({ ...structuredClone(piano.fatto), id, nome,
    prezziLavorazioni: { esempio: { fonte: "PREZZO-RISERVATO", tariffa: "TR-1", importo: 98765, unita: "cad" as const } } });
  const b = variante("b", "Variante due"), a = variante("a", "Variante uno");
  b.locali[1].destinazione = "bagno";
  b.locali[1].nome = "Bagno ospiti";
  b.locali[2].nome = "Bagno padronale";
  a.locali[2].nome = "Bagno principale";
  piano.proposte = [a,b];
  piano.riscontroScala = { stato: "da_verificare" };
  return d;
}

function apri(d: Planimetria) {
  render(<MemoryRouter><EsportaPiantaDialog aperto onChiudi={() => undefined} documento={d} titolo="Casa esempio" versione={7}
    livelloId={d.livelli[0].id} planimetriaId="casa" haProgetto propostaId="a"/></MemoryRouter>);
  fireEvent.click(screen.getByRole("radio", { name: "Confronto bagni PDF" }));
}

async function scegli(nome: string, opzione: RegExp) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: nome }), { key: "ArrowDown" });
  const voce = await screen.findByRole("option", { name: opzione });
  fireEvent.keyDown(voce, { key: "Enter" });
}

beforeEach(() => {
  vi.resetAllMocks();
  const scroll = HTMLElement.prototype.scrollIntoView;
  if (!scroll) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, writable: true, value: () => {} });
  mock.fotogramma.mockResolvedValue({ arrayBuffer: async () => Uint8Array.from(atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl+kAAAAASUVORK5CYII="
  ), c => c.charCodeAt(0)).buffer });
  vi.stubGlobal("URL", class extends URL { static createObjectURL(b: Blob) { mock.file(b); return "blob:bagno"; } static revokeObjectURL() {} });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { mock.scarica(this.download); });
});
afterEach(async () => {
  cleanup();
  await new Promise<void>(resolve => setTimeout(resolve,0));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("confronto bagni dalla finestra Esporta", () => {
  it("sceglie variante e locale da tastiera e scarica le tre alternative in un PDF della versione aperta", async () => {
    const d = documento(), iniziale = structuredClone(d);
    const scrivi = vi.spyOn(PDFPage.prototype, "drawText");
    apri(d);
    expect(screen.getByRole("combobox", { name: "Bagno da confrontare" })).toHaveTextContent("Bagno principale");
    await scegli("Proposta da confrontare", /Variante due/);
    await scegli("Bagno da confrontare", /Bagno padronale/);
    expect(screen.getByRole("combobox", { name: "Bagno da confrontare" })).toHaveTextContent("Bagno padronale");
    fireEvent.click(screen.getByRole("button", { name: "Scarica Confronto bagni PDF" }));
    await waitFor(() => expect(mock.scarica).toHaveBeenCalledOnce(), { timeout: 10000 });
    expect(mock.scarica.mock.calls[0][0]).toMatch(/confronto.*bagni.*\.pdf$/);
    const file: Blob = mock.file.mock.calls.at(-1)![0];
    expect(file.type).toBe("application/pdf");
    const binario = await new Promise<ArrayBuffer>((resolve,reject) => {
      const lettore = new FileReader(); lettore.onload = () => resolve(lettore.result as ArrayBuffer);
      lettore.onerror = () => reject(lettore.error); lettore.readAsArrayBuffer(file);
    });
    const pdf = await PDFDocument.load(new Uint8Array(binario));
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(3);
    expect(mock.fotogramma).toHaveBeenCalledTimes(3);
    const testo = scrivi.mock.calls.map(([testo]) => testo).join("\n");
    expect(testo).toContain("Bagno padronale");
    expect(testo).toContain("Versione 7");
    expect(testo).toContain("Variante due");
    expect(testo).not.toMatch(/Bagno ospiti|Bagno principale|PREZZO-RISERVATO|98765/);
    expect(mock.listini).not.toHaveBeenCalled();
    const letturePreventivi = mock.query.mock.calls.filter(([q]) => q.queryKey[0] === "planimetria-preventivi-allegabili");
    expect(letturePreventivi.length).toBeGreaterThan(0);
    expect(letturePreventivi.every(([q]) => q.enabled === false)).toBe(true);
    expect(d).toEqual(iniziale);
  }, 15000);

  it("lascia riprovare se il renderer fallisce, senza scaricare un PDF parziale", async () => {
    mock.fotogramma.mockRejectedValueOnce(new Error("Rendering 3D non disponibile"));
    apri(documento());
    const pulsante = screen.getByRole("button", { name: "Scarica Confronto bagni PDF" });
    fireEvent.click(pulsante);
    expect(await screen.findByRole("alert")).toHaveTextContent("Rendering 3D non disponibile");
    expect(mock.scarica).not.toHaveBeenCalled();
    expect(pulsante).toBeEnabled();
    fireEvent.click(pulsante);
    await waitFor(() => expect(mock.scarica).toHaveBeenCalledOnce(), { timeout: 10000 });
  });

  it("impedisce il download appena si passa a una proposta senza bagni", async () => {
    const d = documento();
    d.livelli[0].proposte[1].locali.forEach(l => { l.destinazione = "camera"; });
    apri(d);
    const azione = screen.getByRole("button", { name: "Scarica Confronto bagni PDF" });
    expect(azione).toBeEnabled();
    await scegli("Proposta da confrontare", /Variante due/);
    expect(azione).toBeDisabled();
    expect(screen.queryByRole("combobox", { name: "Bagno da confrontare" })).not.toBeInTheDocument();
    expect(mock.scarica).not.toHaveBeenCalled();
  });
});
