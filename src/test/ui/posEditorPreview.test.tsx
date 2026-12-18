/** Full route and real editor: plan preview must block automatic/keyboard writes as well as clicks. */
import type { ReactNode } from "react";
import type { PosRiga } from "@/hooks/usePos";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { posVuoto, type PosContenuto } from "../../../supabase/functions/_shared/posModello";
import { FeatureRoute } from "@/components/auth/FeatureRoute";

const stato = vi.hoisted(() => ({
  errore: null as Error | null,
  puoLeggereComputo: false,
  leggiComputo: vi.fn(),
  fasiExtra: [] as Array<{ id: string; name: string }>,
  pos: null as unknown,
  sceltaPscDaConfermare: false,
  approva: vi.fn(),
  revisione: vi.fn(),
  crea: vi.fn(),
  preview: true,
  salva: vi.fn(),
  // l'avanzamento del PDF: approvazione e anteprima
  approvaInCorso: false,
  fase: null as string | null,
  annulla: vi.fn(),
  anteprimaInCorso: false,
  apriAnteprima: vi.fn(),
}));

const pscDellaProva = () => (stato.pos as { contenuto?: PosContenuto } | null)?.contenuto?.procedure_psc.documento;
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u-1", email: "prova@example.com" }, profile: { first_name: "Mario", last_name: "Rossi" } }) }));
vi.mock("../../../supabase/functions/_shared/posComputo", () => ({
  leggiComputoPerPos: stato.leggiComputo,
}));
vi.mock("@/components/sicurezza/pos/AnteprimaBozzaPos", () => ({
  AnteprimaBozzaPos: ({ contenuto }: { contenuto: PosContenuto }) => <output>{contenuto.impresa.datore_lavoro}</output>,
}));
vi.mock("@/hooks/usePscCommessa", () => ({
  usePscCommessa: () => ({ data: pscDellaProva() ? [{ ...pscDellaProva(), created_at: "" }] : [], isPending: false, isError: false, isFetching: false, refetch: vi.fn() }),
  identificaPsc: vi.fn(),
}));
vi.mock("@/hooks/useAvvioSicurezza", () => ({
  useAvvioSicurezza: () => ({ isLoading: false, isError: false, data: stato.sceltaPscDaConfermare ? null : {
    stato: pscDellaProva() ? "previsto" : "non_previsto", psc: pscDellaProva() ?? null, motivazione: "Verifica dimostrativa", versione: "v1",
  } }),
  useSalvaAvvioSicurezza: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/components/sicurezza/pos/ProdottiLavorazionePos",()=>({ProdottiLavorazionePos:(): null =>null}));
vi.mock("@/lib/sicurezza/apriPdfPos",()=>({apriAnteprimaPos:vi.fn()}));
vi.mock("@/hooks/useAnteprimaPos",()=>({useAnteprimaPos:()=>({apri:stato.apriAnteprima,inCorso:stato.anteprimaInCorso,fase:stato.anteprimaInCorso?stato.fase:null,annulla:stato.annulla})}));
// L'invio per e-mail ha i suoi test (posInvio.test.tsx): qui basta che il pulsante non pretenda un utente collegato.
vi.mock("@/components/sicurezza/pos/InvioPos",()=>({InvioPos:(p:{tipo:string;emissioneId:string|null})=><button type="button" data-testid={`invio-${p.tipo}`} disabled={!p.emissioneId}>Invia</button>,useIncaricoCse:()=>({data:null as null})}));
// Anche la copia firmata ha i suoi test (posCopiaFirmata.test.tsx).
vi.mock("@/components/sicurezza/pos/CopiaFirmataPos",()=>({CopiaFirmataSezione:():null=>null}));
vi.mock("@/hooks/useEmissioniPos",()=>({
 useEmissioniPos:()=>({data:[] as never[],isLoading:false,isError:false}),
 useContenutiPerEmissione:()=>({data:[] as never[],isLoading:false,isError:false}),
 usePreparaEmissione:()=>({mutate:vi.fn(),isPending:false}),
 apriEmissionePos:vi.fn(),
}));
vi.mock("@/hooks/usePos", () => {
  class ErrorePos extends Error {
    constructor(m: string, readonly mancanti: unknown[] = []) { super(m); }
  }
  return {
    ErrorePos,
    chiaveDatiAppPos: (azienda: string, id: string) => ["pos-dati-app", azienda, id],
    usePos: () => ({ data: stato.pos, isLoading: false, error: stato.errore, refetch: vi.fn() }),
    useSalvaPos: () => ({mutate:stato.salva,mutateAsync:stato.salva,isPending:false}),
    useApprovaPos: () => ({ mutate: vi.fn(), mutateAsync: stato.approva, isPending: stato.approvaInCorso, fase: stato.approvaInCorso ? stato.fase : null, annulla: stato.annulla }),
    useNuovaRevisione: () => ({ mutate: stato.revisione, mutateAsync: stato.revisione, isPending: false }),
    useCreaPos: () => ({ mutate: stato.crea, mutateAsync: stato.crea, isPending: false }),
    datiAppPos: vi.fn(() => new Promise(() => {})),
    lavorazioniAiPos: vi.fn(),
    chiamaServerPos: vi.fn().mockResolvedValue({ lettura: null }),
    caricaAllegatoPos: vi.fn(),
    linkAllegatoPos: vi.fn(),
  };
});
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewSicurezzaCantiere: true, isAdmin: true, solaLettura: false, canViewOrders: stato.puoLeggereComputo }),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az-1" }));

import { chiamaServerPos, datiAppPos, lavorazioniAiPos } from "@/hooks/usePos";
import PosEditor from "@/pages/azienda/sicurezza/PosEditor";

vi.mock("@/hooks/useFascicoloCantiere", () => ({
  useFasiFascicolo: (companyId: string, orderId: string) => ({ data: [{ id: "fase-demo", name: "Preparazione del cantiere" }, ...stato.fasiExtra].map(f => ({...f,company_id:companyId,order_id:orderId})), isError: false }),
  useCommesseFascicolo: () => ({ data: [] as never[], isLoading: false, isError: false }),
}));


vi.mock("@/hooks/useFeatureAccess", () => ({
  useFeatureAccess: () => ({
    isPreview: stato.preview, isEnabled: !stato.preview,
    accessLevel: stato.preview ? "preview" : "enabled", isLoading: false, isFetching: false,
    isError: false, errorMessage: null as string | null, refetch: vi.fn(),
  }),
}));
// Deliberately omit the click interceptor: the route context/editor must enforce preview independently.
vi.mock("@/components/feature-preview/PreviewModeWrapper", () => ({
  PreviewModeWrapper: ({ children }: { children: ReactNode }) => <div data-testid="plan-preview">{children}</div>,
}));

beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});
beforeEach(() => {
  vi.useFakeTimers();
  stato.preview = true;
  stato.approva.mockReset(); stato.salva.mockReset(); stato.crea.mockReset(); stato.revisione.mockReset();
  stato.apriAnteprima.mockReset();
  vi.mocked(datiAppPos).mockReset();
  vi.mocked(chiamaServerPos).mockReset().mockResolvedValue({ lettura: null, stato: "non_verificabile", voci: [] });
});
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers(); });

function mostra(status = "bozza") {
  const contenuto = posVuoto();
  contenuto.impresa.datore_lavoro = "Documento precedente";
  contenuto.versione_controlli = 1;
  contenuto.versione_prodotti = undefined;
  const fonte = posVuoto();
  fonte.impresa.datore_lavoro = "Fonte aziendale già in memoria";
  const riga: PosRiga = {
    id: "pos-1", company_id: "az-1", order_id: "ord-1", status, revisione: status === "approvato" ? 1 : 0,
    revisioni: [], contenuto, daCompilare: true, iter: {},
    approvato_da_nome: null, approvato_il: null, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z",
    commessa: { order_code: "DEMO-POS", description: "Dati sintetici" },
  };
  stato.pos = riga;
  stato.salva.mockResolvedValue({ ...riga, updated_at: "2026-12-02T10:00:00Z" });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const app: Awaited<ReturnType<typeof datiAppPos>> = { contenuto: fonte, contesto: { mezzi: [], subappaltatori: [], fasi: [], avvisi: [] } };
  qc.setQueryData(["pos-dati-app", "az-1", "pos-1"], app);
  vi.mocked(datiAppPos).mockResolvedValue(app);
  return render(<QueryClientProvider client={qc}>
    <MemoryRouter initialEntries={["/azienda/sicurezza-cantiere/pos/pos-1"]}>
      <Routes><Route path="/azienda/sicurezza-cantiere/pos/:id" element={<FeatureRoute featureKey="cantieri_avanzati"><PosEditor /></FeatureRoute>} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>);
}

const nessunaScrittura = () => {
  expect(stato.salva).not.toHaveBeenCalled();
  expect(stato.approva).not.toHaveBeenCalled();
  expect(stato.crea).not.toHaveBeenCalled();
  expect(stato.revisione).not.toHaveBeenCalled();
  expect(lavorazioniAiPos).not.toHaveBeenCalled();
  expect(vi.mocked(chiamaServerPos).mock.calls.every(([body]) => body.azione === "verifica_variazioni")).toBe(true);
};

describe("POS nella route del piano in anteprima", () => {
  it("non precompila né aggiorna una bozza legacy e non autosalva anche con fonti già in cache", async () => {
    mostra();
    expect(screen.getByTestId("plan-preview")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Documento precedente")).toHaveAttribute("readonly");
    expect(screen.queryByDisplayValue("Fonte aziendale già in memoria")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Prepara la bozza POS" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approva e prepara PDF" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aggiungi una scheda vuota" })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("button", { name:"Altre azioni" }),{key:"ArrowDown"});
    expect(screen.queryByRole("menuitem", {name:"Prepara la bozza POS"})).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", {name:"Approva e prepara PDF"})).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("menu"),{key:"Escape"});
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(datiAppPos).not.toHaveBeenCalled();
    nessunaScrittura();
  });

  it("mantiene disponibile la lettura del PDF salvato senza approvare o creare revisioni", async () => {
    mostra("approvato");
    expect(screen.queryByRole("button", { name: "Nuova revisione" })).not.toBeInTheDocument();
    const pdf = screen.getByRole("button", { name: "PDF dalla versione salvata" });
    expect(pdf).toBeEnabled();
    fireEvent.click(pdf);
    expect(stato.apriAnteprima).toHaveBeenCalledWith("az-1", "pos-1");
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    nessunaScrittura();
  });

  it("l’accesso pieno conserva la precompilazione e l’autosave della bozza", async () => {
    stato.preview = false;
    mostra();
    expect(screen.queryByTestId("plan-preview")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("Fonte aziendale già in memoria")).not.toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "Continua compilazione" })).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
    expect(stato.salva).toHaveBeenCalledTimes(1);
    expect(stato.salva).toHaveBeenCalledWith(expect.objectContaining({ contenuto: expect.objectContaining({ versione_controlli: 2, versione_prodotti: 1 }) }));
  });
});
