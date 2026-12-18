/**
 * L'editor del POS disegnato davvero: le undici sezioni del modello, la
 * completezza, «Approva» che su un POS incompleto mostra le voci mancanti
 * invece di chiamare il server, un POS approvato in sola lettura con «Nuova
 * revisione», e una scheda proposta dall'AI che chiede la conferma.
 */
import { act, cleanup, fireEvent, render, screen,  } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { posVuoto, type PosContenuto } from "../../../supabase/functions/_shared/posModello";

// In JSDOM le prove con più passaggi ridisegnano tutte le sezioni dell’editor.
vi.setConfig({ testTimeout: 15_000 });

const stato = vi.hoisted(() => ({
  errore: null as Error | null,
  company: "az-1",
  puoScrivere: true,
  puoLeggereComputo: false,
  leggiComputo: vi.fn(),
  fasiExtra: [] as Array<{ id: string; name: string }>,
  pos: null as unknown,
  sceltaPscDaConfermare: false,
  approva: vi.fn(),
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
  const mut = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  class ErrorePos extends Error {
    constructor(m: string, readonly mancanti: unknown[] = []) { super(m); }
  }
  return {
    ErrorePos,
    chiaveDatiAppPos: (azienda: string, id: string) => ["pos-dati-app", azienda, id],
    usePos: () => ({ data: stato.pos, isLoading: false, error: stato.errore, refetch: vi.fn() }),
    useSalvaPos: () => ({mutate:stato.salva,mutateAsync:stato.salva,isPending:false}),
    useApprovaPos: () => ({ mutate: vi.fn(), mutateAsync: stato.approva, isPending: stato.approvaInCorso, fase: stato.approvaInCorso ? stato.fase : null, annulla: stato.annulla }),
    useNuovaRevisione: mut,
    datiAppPos: vi.fn(() => new Promise(() => {})),
    lavorazioniAiPos: vi.fn(),
    chiamaServerPos: vi.fn().mockResolvedValue({ lettura: null }),
    caricaAllegatoPos: vi.fn(),
    linkAllegatoPos: vi.fn(),
  };
});
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewSicurezzaCantiere: stato.puoScrivere, isAdmin: stato.puoScrivere, solaLettura: !stato.puoScrivere, canViewOrders: stato.puoLeggereComputo }),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => stato.company }));

import { chiamaServerPos, datiAppPos, lavorazioniAiPos } from "@/hooks/usePos";
import PosEditor from "@/pages/azienda/sicurezza/PosEditor";

vi.mock("@/hooks/useFascicoloCantiere", () => ({
  useFasiFascicolo: () => ({ data: [{ id: "fase-demo", name: "Preparazione del cantiere" }, ...stato.fasiExtra], isError: false }),
  useCommesseFascicolo: () => ({ data: [] as never[], isLoading: false, isError: false }),
}));

beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
  if (!("structuredClone" in globalThis)) {
    (globalThis as unknown as { structuredClone: unknown }).structuredClone = (v: unknown) => JSON.parse(JSON.stringify(v));
  }
});
afterEach(() => { cleanup(); vi.useRealTimers(); stato.errore = null; stato.puoLeggereComputo = false; stato.leggiComputo.mockReset(); stato.fasiExtra = []; stato.sceltaPscDaConfermare = false; stato.approva.mockReset(); stato.salva.mockReset(); stato.approvaInCorso = false; stato.anteprimaInCorso = false; stato.fase = null; stato.annulla.mockReset(); stato.apriAnteprima.mockReset(); vi.mocked(lavorazioniAiPos).mockReset(); vi.mocked(datiAppPos).mockImplementation(() => new Promise(() => {})); vi.mocked(chiamaServerPos).mockReset().mockResolvedValue({ lettura: null }); });

function riga(contenuto: PosContenuto, status = "bozza") {
  // The complete fixture now includes a declared PSC original; this suite exercises save concurrency, not source verification.
  if(contenuto.procedure_psc.psc_presente)contenuto={...contenuto,versione_psc:1,procedure_psc:{...contenuto.procedure_psc,documento:{archivio:"sicurezza_documenti",id:"psc-fixture",company_id:"az-1",order_id:"ord-1",titolo:"PSC sintetico per test",file_name:"psc.pdf",file_path:"az-1/documenti/ord-1/psc.pdf",data_documento:"2026-10-27",revisione:"02",sha256:"a".repeat(64)}}};
  if(status==="bozza") contenuto={...contenuto,versione_prodotti:1,lavorazioni:contenuto.lavorazioni.map(l=>({...l,prodotti_riesaminati:true}))};
  return {
    id: "pos-1", company_id: "az-1", order_id: "ord-1", status, revisione: status === "approvato" ? 1 : 0,
    revisioni: [{ rev: 0, data: "2026-09-24", descrizione: "Prima emissione" }], contenuto, daCompilare: false, iter: {},
    approvato_da_nome: status === "approvato" ? "Mario Rossi" : null, approvato_il: status === "approvato" ? "2026-09-24T10:00:00Z" : null,
    created_at: "2026-09-24T09:00:00Z", updated_at: "2026-09-24T09:00:00Z",
    commessa: { order_code: "ORD-2026-029", description: "Cappotto termico" },
  };
}

function mostra(qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const albero=()=> <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/azienda/sicurezza-cantiere/pos/pos-1"]}>
        <Routes><Route path="/azienda/sicurezza-cantiere/pos/:id" element={<PosEditor />} /><Route path="/azienda/sicurezza-cantiere" element={<p>Elenco POS prova</p>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>;
  const view=render(albero());
  const tutto=screen.queryByRole("button",{name:"Apri tutto"});if(tutto)fireEvent.click(tutto);
  return {...view,aggiorna:()=>view.rerender(albero())};
}


const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
function contenuto() { const c = posVuoto(); c.versione_prodotti = 1; return c; }
beforeEach(() => { stato.company = "az-1"; stato.puoScrivere = true; stato.pos = riga(contenuto()); vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }); });

describe("autosalvataggio dentro l’editor POS", () => {
  it("salva il contenuto senza iter e recupera dal server simulato soltanto quanto era stato confermato", async () => {
    let server = stato.pos as ReturnType<typeof riga>;
    stato.salva.mockImplementation(async (campi: { contenuto?: PosContenuto; iter?: object; attesa_updated_at: string }) => {
      server = { ...server, contenuto: structuredClone(campi.contenuto!), updated_at: "2026-09-24T10:00:00Z" };
      return server;
    });
    const prima = mostra();
    fireEvent.change(screen.getByLabelText("Datore di lavoro"), { target: { value: "Datore aggiornato" } });
    fireEvent.change(screen.getByLabelText("Firmato dal datore di lavoro il"), { target: { value: "2026-12-02" } });
    await tick(2999); expect(stato.salva).not.toHaveBeenCalled();
    await tick(1);
    expect(stato.salva).toHaveBeenCalledTimes(1);
    expect(lavorazioniAiPos).not.toHaveBeenCalled();
    expect(stato.salva.mock.calls[0][0]).toMatchObject({ contenuto: { impresa: { datore_lavoro: "Datore aggiornato" } }, attesa_updated_at: "2026-09-24T09:00:00Z" });
    expect(stato.salva.mock.calls[0][0].iter).toBeUndefined();
    expect(screen.getByLabelText("Firmato dal datore di lavoro il")).toHaveValue("2026-12-02");
    expect(screen.getByRole("button", { name: "Salva" })).toBeVisible(); // l'iter rimane da salvare a mano
    prima.unmount(); stato.pos = server; mostra();
    expect(screen.getByLabelText("Datore di lavoro")).toHaveValue("Datore aggiornato");
    expect(screen.getByLabelText("Firmato dal datore di lavoro il")).toHaveValue("");
    await tick(30000); expect(stato.salva).toHaveBeenCalledTimes(1);
  });
  it("una firma in bozza attende Salva manuale e usa la versione aggiornata dall’autosalvataggio", async () => {
    stato.salva.mockResolvedValue({ ...(stato.pos as ReturnType<typeof riga>), updated_at: "2026-09-24T10:00:00Z" });
    mostra(); fireEvent.change(screen.getByLabelText("Firmato dal datore di lavoro il"), { target: { value: "2026-12-02" } });
    await tick(30000); expect(stato.salva).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Datore di lavoro"), { target: { value: "Contenuto da salvare" } });
    await tick(3000); expect(stato.salva).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Salva" })); await tick(0);
    expect(stato.salva).toHaveBeenCalledTimes(2);
    expect(stato.salva.mock.calls[1][0]).toMatchObject({ iter: { firma_datore_il: "2026-12-02" }, attesa_updated_at: "2026-09-24T10:00:00Z" });
    expect(stato.salva.mock.calls[1][0].contenuto).toBeUndefined();
    expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
  });
  it("non considera salvata una modifica arrivata durante il pending e usa il nuovo timestamp al giro successivo", async () => {
    let completa!: (valore: ReturnType<typeof riga>) => void;
    stato.salva.mockReturnValueOnce(new Promise(resolve => { completa = resolve; }));
    stato.salva.mockResolvedValue({ ...(stato.pos as ReturnType<typeof riga>), updated_at: "2026-09-24T11:00:00Z" });
    mostra(); fireEvent.change(screen.getByLabelText("Datore di lavoro"), { target: { value: "Primo testo" } });
    await tick(3000);
    fireEvent.change(screen.getByLabelText("Datore di lavoro"), { target: { value: "Secondo testo" } });
    await tick(9000); expect(stato.salva).toHaveBeenCalledTimes(1);
    await act(async () => completa({ ...(stato.pos as ReturnType<typeof riga>), updated_at: "2026-09-24T10:00:00Z" }));
    expect(screen.getByLabelText("Datore di lavoro")).toHaveValue("Secondo testo");
    await tick(3000);
    expect(stato.salva).toHaveBeenCalledTimes(2);
    expect(stato.salva.mock.calls[1][0]).toMatchObject({ contenuto: { impresa: { datore_lavoro: "Secondo testo" } }, attesa_updated_at: "2026-09-24T10:00:00Z" });
  });
  it("conserva l’input nuovo anche quando input e risposta arrivano nello stesso batch React", async () => {
    let completa!: (valore: ReturnType<typeof riga>) => void;
    stato.salva.mockReturnValueOnce(new Promise(resolve => { completa = resolve; }));
    stato.salva.mockResolvedValue({ ...(stato.pos as ReturnType<typeof riga>), updated_at: "2026-09-24T11:00:00Z" });
    mostra(); fireEvent.change(screen.getByLabelText("Datore di lavoro"), { target: { value: "Primo testo" } });
    await tick(3000);
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Datore di lavoro"), { target: { value: "Input nello stesso batch" } });
      completa({ ...(stato.pos as ReturnType<typeof riga>), updated_at: "2026-09-24T10:00:00Z" });
      await Promise.resolve();
    });
    expect(screen.getByLabelText("Datore di lavoro")).toHaveValue("Input nello stesso batch");
    expect(screen.getByRole("button", { name: "Salva" })).toBeVisible();
    await tick(3000); expect(stato.salva).toHaveBeenCalledTimes(2);
    expect(stato.salva.mock.calls[1][0].contenuto.impresa.datore_lavoro).toBe("Input nello stesso batch");
  });
  it("dopo un conflitto mantiene il testo e sospende ogni retry finché l’utente lo richiede", async () => {
    stato.salva.mockRejectedValueOnce(new Error("Il POS è stato modificato da un altro utente"));
    stato.salva.mockResolvedValue({ ...(stato.pos as ReturnType<typeof riga>), updated_at: "2026-09-24T10:00:00Z" });
    mostra(); fireEvent.change(screen.getByLabelText("Datore di lavoro"), { target: { value: "Testo da mantenere" } });
    await tick(3000);
    expect(screen.getByText("Salvataggio automatico sospeso. Le modifiche restano aperte qui.").closest('[role="alert"]')).toBeVisible();
    expect(screen.getByLabelText("Datore di lavoro")).toHaveValue("Testo da mantenere");
    await tick(60000); expect(stato.salva).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Riprova il salvataggio" })); await tick(0);
    expect(stato.salva).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Salvataggio automatico sospeso. Le modifiche restano aperte qui.")).toBeNull();
  });
  it("la revoca del permesso cancella il salvataggio programmato", async () => {
    const vista = mostra(); fireEvent.change(screen.getByLabelText("Datore di lavoro"), { target: { value: "Bozza prima della revoca" } });
    await tick(2000); stato.puoScrivere = false; vista.aggiorna(); await tick(30000);
    expect(stato.salva).not.toHaveBeenCalled(); expect(screen.getByText("Sei in sola lettura.")).toBeVisible();
  });
  it("cambiando POS e azienda non invia la bozza precedente nel nuovo contesto", async () => {
    const vista = mostra(); fireEvent.change(screen.getByLabelText("Datore di lavoro"), { target: { value: "Azienda A" } });
    await tick(2000); stato.company = "az-2";
    stato.pos = { ...riga(contenuto()), company_id: "az-2", id: "pos-2" };
    vista.aggiorna(); await tick(30000);
    expect(stato.salva).not.toHaveBeenCalled(); expect(screen.getByLabelText("Datore di lavoro")).toHaveValue("");
  });
  it("non autosalva le firme né i contenuti dei POS approvati", async () => {
    stato.pos = riga(contenuto(), "approvato"); mostra();
    fireEvent.change(screen.getByLabelText("Firmato dal datore di lavoro il"), { target: { value: "2026-12-02" } });
    await tick(30000); expect(stato.salva).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Datore di lavoro")).toHaveAttribute("readonly");
  });
  it("se si chiude prima della pausa non inventa un recupero delle modifiche mai salvate", async () => {
    const vista = mostra(); fireEvent.change(screen.getByLabelText("Datore di lavoro"), { target: { value: "Non ancora salvato" } });
    await tick(2000); vista.unmount(); await tick(30000); mostra();
    expect(stato.salva).not.toHaveBeenCalled(); expect(screen.getByLabelText("Datore di lavoro")).toHaveValue("");
  });
});
