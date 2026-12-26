import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProgettiBacheca } from "@/components/attivita/ProgettiBacheca";
import { GruppoScelte } from "@/components/attivita/GruppoScelte";
import { RigaAttivita, type RigaLavoro } from "@/components/attivita/RigaAttivita";
import { primaRiga } from "@/components/attivita/primaRiga";
import { useCambioRapido } from "@/components/attivita/useCambioRapido";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { DEFAULT_TASK_STATUS_DEFINITIONS as statuses } from "@/lib/taskStatuses";

type Riga = Record<string, unknown> & { id: string; updated_at: string };
const db = vi.hoisted(() => ({ tasks: new Map<string, Record<string, unknown>>(), rpc: [] as unknown[], registro: [] as string[] }));
const avvisi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, effectiveCompany: { id: "a" } }) }));
vi.mock("sonner", () => ({ toast: avvisi }));
vi.mock("@/lib/taskActivityLog", () => ({ logTaskActivity: async (voce: { description: string }) => { db.registro.push(voce.description); } }));
vi.mock("@/integrations/supabase/client", () => {
  /** Una tabella in memoria che rispetta i filtri e la versione, come fa il database. */
  const tabella = () => {
    const filtri: ((r: Record<string, unknown>) => boolean)[] = [];
    let modifica: Record<string, unknown> = {};
    const esegui = () => {
      const righe = [...db.tasks.values()].filter(r => filtri.every(f => f(r)));
      for (const r of righe) Object.assign(r, modifica, { updated_at: String(r.updated_at) + "+" });
      return righe.map(r => ({ id: r.id, updated_at: r.updated_at }));
    };
    const q: Record<string, unknown> = {
      update: (v: Record<string, unknown>) => { modifica = v; return q; },
      eq: (k: string, v: unknown) => { filtri.push(r => r[k] === v); return q; },
      is: (k: string) => { filtri.push(r => r[k] == null); return q; },
      in: (k: string, v: unknown[]) => { filtri.push(r => v.includes(r[k])); return q; },
      select: () => q,
      single: async () => { const [riga] = esegui(); return riga ? { data: riga, error: null as unknown } : { data: null, error: { code: "PGRST116", message: "nessuna riga" } }; },
      maybeSingle: async () => ({ data: esegui()[0] ?? null, error: null as unknown }),
      then: (ok: (v: unknown) => void) => ok({ data: esegui(), error: null }),
    };
    return q;
  };
  return { supabase: {
    from: tabella,
    rpc: async (nome: string, args: Record<string, unknown>) => {
      db.rpc.push([nome, args]);
      const riga = db.tasks.get(String(args.p_id));
      if (riga?.updated_at !== args.p_versione) return { data: null as unknown, error: { message: "cambiata" } };
      Object.assign(riga, { status: args.p_stato, completed_at: args.p_completata_il });
      return { data: {}, error: null };
    },
  } };
});

const nuova = (id: string, extra: Record<string, unknown> = {}) => ({
  id, title: id, company_id: "a", status: "da_fare", priority: "normale", assigned_to: "io", due_date: "2026-12-30",
  completed_at: null, ufficio_id: null, updated_at: "v1", notes: null, category: "altro", ...extra,
}) as unknown as Riga;
/** Quello che c'è nel database per quella riga. */
const scritta = (id: string) => db.tasks.get(id)!;
const apri = vi.fn(), aggiorna = vi.fn();
const contesto = { companyId: "a", userId: "io", admin: true, statuses, puo: () => true, aggiorna };
const ambiente = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const nelDatabase = (righe: Riga[]) => { db.tasks = new Map(righe.map(r => [r.id, { ...r }])); };

function Pagina({ righe, bacheca, aggiungi }: { righe: Riga[]; bacheca?: boolean; aggiungi?: (stato: string) => void }) {
  const { cambia } = useCambioRapido(contesto);
  const riga: RigaLavoro = {
    statuses, persona: () => "Anna Rossi", gestibile: () => true, dataModificabile: () => true, cambia, apri,
    persone: [{ value: "io", label: "Anna Rossi" }, { value: "luca", label: "Luca Bianchi" }], personaModificabile: r => !r.ufficio_id,
  };
  const elenco = righe as unknown as DashboardTask[];
  return bacheca ? <ProgettiBacheca righe={elenco} riga={riga} progetto={() => "Villa Rossi"} aggiungi={aggiungi} />
    : <>{elenco.map(row => <RigaAttivita key={row.id} row={row} riga={riga} />)}</>;
}
function monta(righe: Riga[], extra: { bacheca?: boolean; aggiungi?: (stato: string) => void } = {}) {
  nelDatabase(righe);
  render(<Pagina righe={righe} {...extra} />, { wrapper: ambiente });
}
const casella = (nome: string) => screen.getByRole("button", { name: nome });
const scegli = (campo: string, voce: string) => {
  fireEvent.click(casella(campo));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: voce }));
};
const annulla = () => act(async () => { avvisi.success.mock.calls[0][1].action.onClick(); });

beforeEach(() => { vi.clearAllMocks(); db.rpc = []; db.registro = []; });
afterEach(cleanup);

describe("una riga si cambia senza aprire la scheda e si può tornare indietro", () => {
  it("priorità: scrive, lo racconta nella cronologia e «Annulla» rimette quella di prima", async () => {
    monta([nuova("Rilievo")]);
    scegli("Cambia priorità · Rilievo", "Urgente");
    await waitFor(() => expect(avvisi.success).toHaveBeenCalledWith("Priorità: Urgente", expect.anything()));
    expect(scritta("Rilievo").priority).toBe("urgente");
    await annulla();
    await waitFor(() => expect(scritta("Rilievo").priority).toBe("normale"));
    expect(db.registro).toEqual(["ha modificato la priorità", "ha annullato la modifica: la priorità"]);
    expect(apri).not.toHaveBeenCalled();
  });
  it("stato: «Annulla» passa dal database, che controlla la versione", async () => {
    monta([nuova("Rilievo")]);
    scegli("Cambia stato · Rilievo", "Fatta");
    await waitFor(() => expect(scritta("Rilievo").status).toBe("completata"));
    await waitFor(() => expect(avvisi.success).toHaveBeenCalled());
    await annulla();
    await waitFor(() => expect(scritta("Rilievo").status).toBe("da_fare"));
    expect(db.rpc).toEqual([["annulla_stato_attivita", { p_id: "Rilievo", p_versione: "v1+", p_stato: "da_fare", p_completata_il: null }]]);
  });
  it("scadenza: si toglie e si rimette", async () => {
    monta([nuova("Rilievo")]);
    scegli("Cambia scadenza · Rilievo", "Rimuovi data");
    await waitFor(() => expect(avvisi.success).toHaveBeenCalledWith("Scadenza rimossa", expect.anything()));
    expect(scritta("Rilievo").due_date).toBeNull();
    await annulla();
    await waitFor(() => expect(scritta("Rilievo").due_date).toBe("2026-12-30"));
  });
  it("se un collega l'ha cambiata nel frattempo non sovrascrive niente", async () => {
    monta([nuova("Rilievo")]);
    Object.assign(scritta("Rilievo"), { updated_at: "v2", priority: "alta" });
    scegli("Cambia priorità · Rilievo", "Bassa");
    await waitFor(() => expect(avvisi.error).toHaveBeenCalled());
    expect(scritta("Rilievo").priority).toBe("alta");
    expect(db.registro).toEqual([]);
    expect(aggiorna).toHaveBeenCalled();
  });
});

describe("più righe insieme", () => {
  it("il responsabile cambia dove si può, quelle d'area restano, e «Annulla» rimette ognuna al suo", async () => {
    const righe = [nuova("A"), nuova("B", { assigned_to: "luca" }), nuova("Area", { ufficio_id: "tecnico", assigned_to: null })];
    nelDatabase(righe);
    const { result } = renderHook(() => useCambioRapido(contesto), { wrapper: ambiente });
    let riuscito = false;
    await act(async () => { riuscito = await result.current.cambiaMolte(righe as never, "assigned_to", "luca", "Luca Bianchi"); });
    expect(riuscito).toBe(true);
    expect(["A", "B", "Area"].map(id => scritta(id).assigned_to)).toEqual(["luca", "luca", null]);
    expect(avvisi.success).toHaveBeenCalledWith("2 attività → Luca Bianchi", expect.anything());
    expect(avvisi.warning).toHaveBeenCalledTimes(1);
    await annulla();
    await waitFor(() => expect(scritta("A").assigned_to).toBe("io"));
    expect(scritta("B").assigned_to).toBe("luca");
  });
  it("se nessuna si può più cambiare lo dice e la selezione resta", async () => {
    const righe = [nuova("A")];
    nelDatabase([]);
    const { result } = renderHook(() => useCambioRapido(contesto), { wrapper: ambiente });
    let riuscito = true;
    await act(async () => { riuscito = await result.current.cambiaMolte(righe as never, "priority", "alta"); });
    expect(riuscito).toBe(false);
    expect(avvisi.error).toHaveBeenCalledTimes(1);
  });
});

describe("la finestrella della casella", () => {
  it("parte dalla voce in uso, si scorre con le frecce e il clic fuori la chiude e basta", async () => {
    monta([nuova("Rilievo")]);
    fireEvent.click(casella("Cambia priorità · Rilievo"));
    const voci = within(screen.getByRole("dialog"));
    await waitFor(() => expect(voci.getByRole("button", { name: "Normale" })).toHaveFocus());
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(voci.getByRole("button", { name: "Alta" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(voci.getByRole("button", { name: "Bassa" })).toHaveFocus();
    // Finché è aperta il resto della pagina non riceve clic: quello che la chiude non apre la riga sotto.
    expect(document.body.style.pointerEvents).toBe("none");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.body.style.pointerEvents).not.toBe("none");
  });
  it("per il responsabile si comincia a scrivere il nome", async () => {
    monta([nuova("Rilievo")]);
    fireEvent.click(casella("Cambia assegnatario · Rilievo"));
    const campo = await screen.findByRole("searchbox", { name: "Cerca una persona" });
    await waitFor(() => expect(campo).toHaveFocus());
    fireEvent.change(campo, { target: { value: "luca" } });
    expect(screen.queryByRole("button", { name: "Anna Rossi" })).toBeNull();
    fireEvent.keyDown(campo, { key: "ArrowDown" });
    expect(screen.getByRole("button", { name: "Luca Bianchi" })).toHaveFocus();
  });
});

describe("la bacheca, la stessa per l'agenda personale e per il team", () => {
  it("ogni colonna ha il suo «+» e la scheda si cambia sul posto", async () => {
    const aggiungi = vi.fn();
    monta([nuova("Rilievo"), nuova("Posa", { status: "in_corso" })], { bacheca: true, aggiungi });
    const inCorso = screen.getByRole("region", { name: "In corso" });
    expect(within(inCorso).getByText("Posa")).toBeVisible();
    fireEvent.click(within(inCorso).getByRole("button", { name: /Nuova attività/ }));
    expect(aggiungi).toHaveBeenCalledWith("in_corso");
    scegli("Cambia stato · Rilievo", "In corso");
    await waitFor(() => expect(scritta("Rilievo").status).toBe("in_corso"));
    fireEvent.click(screen.getByText("Rilievo"));
    expect(apri).toHaveBeenCalledWith(expect.objectContaining({ id: "Rilievo" }));
  });
  it("le colonne lunghe si allungano un po' per volta", () => {
    monta(Array.from({ length: 90 }, (_, i) => nuova("Lavoro " + i)), { bacheca: true });
    const daFare = within(screen.getByRole("region", { name: "Da fare" }));
    expect(daFare.getAllByText(/^Lavoro/)).toHaveLength(20);
    fireEvent.click(daFare.getByRole("button", { name: "Mostra altre 50" }));
    expect(daFare.getAllByText(/^Lavoro/)).toHaveLength(70);
    fireEvent.click(daFare.getByRole("button", { name: "Mostra altre 20" }));
    expect(daFare.queryByRole("button", { name: /Mostra/ })).toBeNull();
  });
});

it("le pillole dei filtri del telefono dicono quale è scelta", () => {
  const scegliFiltro = vi.fn();
  render(<GruppoScelte titolo="Stato" valore="a" scegli={scegliFiltro} scelte={[{ value: "a", label: "Attive" }, { value: "b", label: "Scadute" }]} />);
  const gruppo = within(screen.getByRole("group", { name: "Stato" }));
  expect(gruppo.getByRole("button", { name: "Attive" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(gruppo.getByRole("button", { name: "Scadute" }));
  expect(scegliFiltro).toHaveBeenCalledWith("b");
});

it("cambiando pagina l'elenco riparte dalla prima riga, senza saltare se è già in vista", () => {
  const elenco = document.createElement("div");
  const vai = vi.fn();
  elenco.scrollIntoView = vai;
  let alto = 300;
  elenco.getBoundingClientRect = () => ({ top: alto }) as DOMRect;
  elenco.scrollTop = 500;
  primaRiga(elenco);
  expect(elenco.scrollTop).toBe(0);
  expect(vai).not.toHaveBeenCalled();
  alto = -900;
  primaRiga(elenco);
  expect(vai).toHaveBeenCalledWith({ block: "start" });
  expect(() => primaRiga(null)).not.toThrow();
});
