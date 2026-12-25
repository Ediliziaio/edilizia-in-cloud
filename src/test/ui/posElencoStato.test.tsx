/**
 * Resa dell'elenco dei POS: il bollino viene dallo stato unico (`statoPosCommessa`) letto con l'Avvio sicurezza
 * della commessa. Stessa tabella di casi della prova della regola: elenco e regola non possono divergere.
 */
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PosElencoTab } from "@/components/sicurezza/PosElencoTab";
import type { PosRiga } from "@/hooks/usePos";
import type { AvvioSicurezza } from "@/hooks/useAvvioSicurezza";
import { statoPosCommessa } from "@/lib/sicurezza/posIter";
import { avvio, CASI, contenuto, psc, type CasoStato } from "../logic/posStatoCasi";

const state = vi.hoisted(() => ({
  pos: [] as PosRiga[],
  avvii: {} as Record<string, AvvioSicurezza | null>,
  pronto: true,
  errore: false,
  riprova: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null as null, effectiveCompany: null as null }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewSicurezzaCantiere: true, solaLettura: false }) }));
vi.mock("@/hooks/usePos", () => ({
  usePosElenco: () => ({ data: state.pos, isLoading: false, isError: false, refetch: vi.fn() }),
  useModelliPos: () => ({ data: [] as never[], isLoading: false, isError: false }),
  useArchiviaModelloPos: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreaPos: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useEliminaPos: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useAvviiPerElencoPos", () => ({
  useAvviiPerElencoPos: () => ({
    pronto: state.pronto, errore: state.errore, riprova: state.riprova,
    avvioDi: (orderId: string) => state.avvii[orderId] ?? null,
  }),
}));

const orders = [{ id: "c1", order_code: "C-001", description: "Cantiere Roma" }, { id: "c2", order_code: "C-002", description: "Cantiere Milano" }];
function riga(caso: Pick<CasoStato, "status" | "contenuto" | "iter">, id = "p1", order_id = "c1"): PosRiga {
  return {
    id, company_id: "co", order_id, status: caso.status, revisione: 1, revisioni: [], contenuto: caso.contenuto, daCompilare: false,
    iter: caso.iter, approvato_da_nome: "Mario Rossi", approvato_il: "2026-10-01", created_at: "2026-09-26", updated_at: null,
    commessa: { order_code: order_id === "c1" ? "C-001" : "C-002", description: "Cantiere" },
  } as PosRiga;
}
const apri = () => render(<MemoryRouter initialEntries={["/azienda/sicurezza-cantiere"]}><PosElencoTab orders={orders} /></MemoryRouter>);
const bollini = () => [...document.querySelectorAll("[data-stato-pos]")];

beforeEach(() => { state.pos = []; state.avvii = {}; state.pronto = true; state.errore = false; state.riprova.mockReset(); });
afterEach(cleanup);

describe("elenco POS: bollino dallo stato unico", () => {
  it.each(CASI)("stessa risposta della regola: $nome", (caso) => {
    state.pos = [riga(caso)];
    state.avvii = { c1: caso.avvio };
    apri();
    const stato = statoPosCommessa(caso, caso.avvio);
    const attesi = { negativo: "negativo", da_fare: "da_fare", a_posto: "a_posto", bozza: null, archiviato: null }[stato.livello];
    const visti = bollini();
    if (!attesi) return expect(visti).toHaveLength(0);
    expect(visti.length).toBeGreaterThan(0);
    for (const b of visti) expect(b).toHaveAttribute("data-stato-pos", attesi);
    if (stato.livello === "da_fare") expect(visti[0]).toHaveTextContent(stato.prossimoPasso!);
    if (stato.livello === "negativo") expect(visti[0]).toHaveTextContent("Verifica negativa: i lavori non possono iniziare");
  });

  it("PSC cambiato dopo l'approvazione: giallo con il passo da fare, non più verde", () => {
    const approvato = { status: "approvato", contenuto: contenuto("affidataria", psc("1")),
      iter: { firma_datore_il: "2026-10-01", cse_inviato_il: "2026-10-02", cse_ricevuto_il: "2026-10-03", cse_esito: "positivo" as const, cse_esito_il: "2026-10-10" } };
    state.pos = [riga(approvato)];
    state.avvii = { c1: avvio("previsto", psc("1")) };
    const { unmount } = apri();
    expect(bollini()[0]).toHaveAttribute("data-stato-pos", "a_posto");
    expect(bollini()[0]).toHaveTextContent("Firma e verifiche registrate");
    unmount();

    state.avvii = { c1: avvio("previsto", psc("2")) };
    apri();
    expect(bollini()[0]).toHaveAttribute("data-stato-pos", "da_fare");
    expect(bollini()[0]).toHaveTextContent("Da fare: Allinea il POS alla revisione vigente del PSC e riesamina le procedure.");
    expect(screen.getByText("Da fare:").className).toMatch(/orange/);
    expect(screen.queryByText("Firma e verifiche registrate")).not.toBeInTheDocument();
  });

  it("esito negativo del CSE su un POS senza PSC: rosso", () => {
    state.pos = [riga({ status: "approvato", contenuto: contenuto("affidataria"), iter: { firma_datore_il: "2026-10-01", cse_esito: "negativo" } })];
    state.avvii = { c1: avvio("previsto", psc("1")) };
    apri();
    expect(bollini()[0]).toHaveAttribute("data-stato-pos", "negativo");
    expect(bollini()[0].className).toMatch(/red/);
  });

  it("ogni riga legge l'Avvio della propria commessa", () => {
    const firmato = { status: "approvato", contenuto: contenuto("affidataria"), iter: { firma_datore_il: "2026-10-01" } };
    state.pos = [riga(firmato, "p1", "c1"), riga(firmato, "p2", "c2")];
    state.avvii = { c1: avvio("non_previsto") }; // c2 non ha ancora la decisione
    apri();
    expect(bollini().map((b) => b.getAttribute("data-stato-pos")).sort()).toEqual(["a_posto", "da_fare"]);
    expect(screen.getByText(/Conferma l’applicabilità del PSC in Avvio sicurezza/)).toBeInTheDocument();
  });

  it.each([["sta caricando", false], ["non si legge", true]])("l'esito negativo resta rosso anche se l'Avvio %s", (_n, errore) => {
    state.pos = [riga({ status: "approvato", contenuto: contenuto("affidataria"), iter: { cse_esito: "negativo" } })];
    state.pronto = false;
    state.errore = errore;
    apri();
    expect(bollini()[0]).toHaveAttribute("data-stato-pos", "negativo");
  });

  it("finché l'Avvio non è arrivato non mostra nessun bollino, e se la lettura fallisce lo dice", () => {
    state.pos = [riga({ status: "approvato", contenuto: contenuto("affidataria"), iter: { firma_datore_il: "2026-10-01" } })];
    state.pronto = false;
    const { unmount } = apri();
    expect(bollini()).toHaveLength(0);
    unmount();
    state.errore = true;
    apri();
    expect(bollini()).toHaveLength(0);
    expect(screen.getByText(/Stato rispetto alla commessa non disponibile/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Riprova" })[0]);
    expect(state.riprova).toHaveBeenCalledTimes(1);
  });
});
