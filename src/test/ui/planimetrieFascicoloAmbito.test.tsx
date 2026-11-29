import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { EsportaPiantaDialog } from "@/components/planimetrie/EsportaPiantaDialog";

const mocks = vi.hoisted(() => ({ company: { id: "azienda", name: "Demo" } as { id: string; name: string } | null, esporta: vi.fn(async (_opzioni: Record<string, unknown>) => ({ dati: new Uint8Array([1]), pagine: 1, immaginiRender: 0, avvisi: 0 })) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: mocks.company }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewPreventivi: false }) }));
vi.mock("@/hooks/useBranding", () => ({ useBranding: () => ({ branding: null as null }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }: { queryKey: string[] }): { data: unknown[] | { name: string } } => ({ data: queryKey[0].includes("preventivi") ? [] : { name: "Demo" } }) }));
vi.mock("@/components/shared/CampoIndirizzo", () => ({ CampoIndirizzo: () => <input aria-label="Indirizzo del cantiere" /> }));
vi.mock("@/lib/planimetrie/fascicoloDati", () => ({ renderPerFascicolo: async (): Promise<unknown[]> => [], sorgentePerFascicolo: async (): Promise<null> => null, campioniPersonaliPerFascicolo: async (): Promise<unknown[]> => [], documentoOriginalePerFascicolo: async (): Promise<null> => null }));
vi.mock("@/lib/planimetrie/fascicoloPdf", () => ({ esportaFascicolo: mocks.esporta }));
vi.mock("@/components/planimetrie/editor/paginaPdf", () => ({ conPaginePdf: async (): Promise<null> => null }));

beforeEach(() => {
  mocks.esporta.mockClear();
  mocks.company = { id: "azienda", name: "Demo" };
  vi.stubGlobal("URL", class extends URL { static createObjectURL() { return "blob:prova"; } static revokeObjectURL() {} });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});
afterEach(async () => {
  cleanup();
  // Radix ripristina il focus con un timer dopo lo smontaggio del dialogo.
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("stato del progetto conservato fino al fascicolo", () => {
  it.each([
    { ambito: "fatto", haProgetto: true, propostaId: undefined as string | undefined },
    { ambito: "progetto:rinnovo", haProgetto: false, propostaId: "rinnovo" },
  ])("esporta $ambito anche su un piano che non ha opere della proposta", async ({ ambito, haProgetto, propostaId }) => {
    const documento = structuredClone(bilocale) as unknown as Planimetria;
    const primo = documento.livelli[0];
    primo.proposte = [{ ...structuredClone(primo.fatto), id: "rinnovo", nome: "Rinnovo" }];
    const secondo: Planimetria["livelli"][number] = { ...structuredClone(primo), id: "p1", nome: "Piano primo", quota: 300, proposte: [] };
    for (const oggetti of [secondo.fatto.muri, secondo.fatto.aperture, secondo.fatto.locali, secondo.fatto.elementi, secondo.fatto.quote, secondo.fatto.testi]) for (const o of oggetti) o.id = `p1-${o.id}`;
    for (const a of secondo.fatto.aperture) a.muroId = `p1-${a.muroId}`;
    for (const e of secondo.fatto.elementi) if (e.localeId) e.localeId = `p1-${e.localeId}`;
    documento.livelli.push(secondo);
    render(<EsportaPiantaDialog aperto onChiudi={() => undefined} documento={documento} titolo="Casa" versione={3} livelloId={ambito === "fatto" ? primo.id : secondo.id} planimetriaId="casa" haProgetto={haProgetto} ambitoIniziale={ambito} propostaId={propostaId} />);
    expect(screen.getByRole("combobox", { name: "Render da includere" })).toHaveTextContent("Ultimo render per stanza");
    fireEvent.click(screen.getByRole("button", { name: "Scarica Fascicolo completo PDF" }));
    await waitFor(() => expect(mocks.esporta).toHaveBeenCalledWith(expect.objectContaining({ ambito, versione: 3, renderDaIncludere: "ultimi" })));
    await waitFor(() => expect(screen.getByRole("button", { name: "Scarica Fascicolo completo PDF" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Sfoglia il PDF" }));
    expect(screen.getByRole("region", { name: "Lettura del fascicolo" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Torna alle opzioni" }));
    fireEvent.click(screen.getByRole("button", { name: "Scarica Fascicolo completo PDF" }));
    expect(mocks.esporta).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText("Committente (facoltativo)"), { target: { value: "Cliente Prova" } });
    expect(screen.queryByRole("button", { name: "Sfoglia il PDF" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Scarica Fascicolo completo PDF" }));
    await waitFor(() => expect(mocks.esporta).toHaveBeenCalledWith(expect.objectContaining({
      cartiglio: expect.objectContaining({ cliente: "Cliente Prova" }),
    })));
  });
});

it("propone il download preliminare quando manca il riscontro di scala", async () => {
  const documento = structuredClone(bilocale) as unknown as Planimetria;
  const livello = documento.livelli[0];
  livello.riscontroScala = { stato: "da_verificare" };
  render(<EsportaPiantaDialog aperto onChiudi={() => undefined} documento={documento} titolo="Rilievo" versione={1} livelloId={livello.id} haProgetto={false} />);
  const bozza = screen.getByRole("button", { name: "Scarica bozza preliminare PDF" });
  const viste = screen.getByRole("switch", { name: /Includi anteprime 3D stimate/ });
  expect(viste).toBeChecked();
  expect(bozza).toBeEnabled();
  fireEvent.click(bozza);
  await waitFor(() => expect(mocks.esporta).toHaveBeenCalledWith(expect.objectContaining({ modalita: "preliminare", viste3DPreliminari: true })));
  expect(screen.queryByRole("button", { name: "Scarica Fascicolo completo PDF" })).not.toBeInTheDocument();
  await waitFor(() => expect(bozza).toBeEnabled());
  fireEvent.click(viste);
  fireEvent.click(bozza);
  await waitFor(() => expect(mocks.esporta).toHaveBeenCalledWith(expect.objectContaining({ modalita: "preliminare", viste3DPreliminari: false })));
});

it.each(["PDF", "CSV"])("scarica il computo %s della proposta anche se la scala è preliminare", async formato => {
  const documento = structuredClone(bilocale) as unknown as Planimetria;
  const livello = documento.livelli[0];
  livello.riscontroScala = { stato: "da_verificare" };
  livello.proposte = [{ ...structuredClone(livello.fatto), id: "var", nome: "Distribuzione" }];
  const api = await import("@/lib/planimetrie/computoPlanimetriaExport");
  const scarica = vi.spyOn(api, "scaricaComputoPlanimetria").mockResolvedValue(undefined);
  render(<EsportaPiantaDialog aperto onChiudi={() => undefined} documento={documento} titolo="Casa" versione={2} livelloId={livello.id} haProgetto propostaId="var"/>);
  fireEvent.click(screen.getByText("Computo metrico " + formato));
  expect(screen.getByRole("combobox", { name: "Proposta da computare" })).toHaveTextContent("Distribuzione");
  fireEvent.click(screen.getByRole("button", { name: "Scarica Computo metrico " + formato }));
  await waitFor(() => expect(scarica).toHaveBeenCalledWith(documento, expect.objectContaining({ varianteId: "var", includiPrezzi: false, modoImpianti: "integrazione" }), formato.toLowerCase()));
});


it.each([false, true])("conserva l'originale esplicito per un ID offline e usa l'archivio se aziendale: %s", async aziendale => {
  mocks.company = aziendale ? { id: "azienda", name: "Demo" } : null;
  const documento = structuredClone(bilocale) as unknown as Planimetria;
  const originale = new File([new Uint8Array([1, 2, 3])], "tavola-originale.jpg", { type: "image/jpeg" });
  render(<EsportaPiantaDialog aperto onChiudi={() => undefined} documento={documento}
    documentoOriginale={originale} planimetriaId="progetto-con-archivio-render"
    titolo="Casa" versione={1} livelloId={documento.livelli[0].id} haProgetto={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Scarica Fascicolo completo PDF" }));
  await waitFor(() => expect(mocks.esporta).toHaveBeenCalled());
  expect(mocks.esporta.mock.calls[0][0].originaleDiRiferimento)
    .toEqual(aziendale ? undefined : { nome: "tavola-originale.jpg" });
});


it("separa presentazione e fascicolo tecnico nella cache e conserva i controlli preliminari", async () => {
  const documento = structuredClone(bilocale) as unknown as Planimetria;
  const livello = documento.livelli[0];
  livello.riscontroScala = { stato: "da_verificare" };
  render(<EsportaPiantaDialog aperto onChiudi={() => undefined} documento={documento} titolo="Casa" versione={4} livelloId={livello.id} haProgetto={false}/>);
  expect(screen.getByText("Presentazione cliente PDF")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Scarica bozza preliminare PDF" }));
  await waitFor(() => expect(mocks.esporta).toHaveBeenCalledWith(expect.objectContaining({ profilo: "tecnico", modalita: "preliminare", versione: 4 })));
  await waitFor(() => expect(screen.getByRole("button", { name: "Sfoglia il PDF" })).toBeVisible());
  fireEvent.click(screen.getByText("Presentazione cliente PDF"));
  expect(screen.queryByRole("button", { name: "Sfoglia il PDF" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Scarica bozza preliminare PDF" }));
  await waitFor(() => expect(mocks.esporta).toHaveBeenCalledWith(expect.objectContaining({ profilo: "cliente", modalita: "preliminare", versione: 4, renderDaIncludere: "ultimi" })));
  expect(mocks.esporta).toHaveBeenCalledTimes(2);
});
