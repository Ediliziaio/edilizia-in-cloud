// «Da preparare» e «Da comprare» nella pagina Magazzino: leggono la merce con lo stato che dicono ordini e bolle, e il
// magazzino scritto sulla commessa. Prima, con un magazzino solo, l'elenco era vuoto mentre il contatore diceva 24.
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

type Lettura = { fonte: string; conta: boolean; colonne: string; ordini: string[]; filtri: string[] };
const m = vi.hoisted(() => ({
  magazzini: [] as { id: string }[],
  altriDepositi: false,
  senzaAssegnazioni: false,
  letture: [] as Lettura[],
  merce: [] as { id: string; status: string; order: { id: string } }[],
  avvisi: [] as string[],
}));
vi.mock("sonner", () => ({ toast: Object.fromEntries(["success", "info", "error"].map((t) => [t, (testo: string) => m.avvisi.push(`${t}: ${testo}`)])) }));
vi.mock("@/integrations/supabase/client", () => {
  const richiesta = (fonte: string, conta: boolean, righe: () => unknown[]) => {
    const lettura: Lettura = { fonte, conta, colonne: "", ordini: [], filtri: [] };
    m.letture.push(lettura);
    const q: Record<string, unknown> = {};
    const segna = (nome: string) => (...a: unknown[]) => { lettura.filtri.push(`${nome} ${a.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(" ")}`); return q; };
    Object.assign(q, {
      select: (colonne: string) => { lettura.colonne = colonne ?? ""; return q; }, order: (colonna: string) => { lettura.ordini.push(colonna); return q; }, limit: () => q, range: () => q,
      ...Object.fromEntries(["eq", "neq", "is", "in", "not", "or", "gte", "lte", "lt", "gt", "update"].map((n) => [n, segna(n)])),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: righe(), count: righe().length, error: null as unknown }).then(ok),
    });
    return q;
  };
  const canale = { on: () => canale, subscribe: () => canale };
  return {
    supabase: {
      channel: () => canale, removeChannel: () => Promise.resolve(),
      from: (tabella: string) => richiesta(tabella, false, () => tabella === "order_statuses" ? [{ id: "chiusa", position: 9 }] : tabella === "order_items" ? [{ id: "r1" }, { id: "r2" }] : []),
      rpc: (funzione: string, dati: { p_company: string }, opzioni: { count?: string }) => richiesta(`${funzione} ${dati.p_company}`, opzioni.count === "exact", () => m.merce),
    },
  };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" }, user: { id: "u" } }) }));
vi.mock("@/hooks/useWarehouses", () => ({ useWarehouses: () => ({ warehouses: m.magazzini, altriDepositi: m.altriDepositi, senzaAssegnazioni: m.senzaAssegnazioni }) }));
import { OperativitaMateriali } from "@/components/orders/OperativitaMateriali";
import { FiltriInUso } from "@/components/shared/FiltriInUso";
import { useWarehouseData } from "@/hooks/useWarehouseData";

const apri = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useWarehouseData(true), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>,
  });
};
const merce = () => m.letture.filter((l) => l.fonte === "magazzino_righe az");
const elenco = () => merce().filter((l) => l.conta);
const REGOLA_APERTE = "or current_status_id.is.null,current_status_id.neq.chiusa";

describe("articoli delle commesse nella pagina Magazzino", () => {
  beforeEach(() => { m.letture.length = 0; m.avvisi.length = 0; m.merce = []; m.magazzini = [{ id: "m1" }]; m.altriDepositi = false; m.senzaAssegnazioni = false; });

  it("apre solo la merce della commessa e usa lo stato di ordini e bolle", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter>
      <OperativitaMateriali azienda="az" ordine="c1" />
    </MemoryRouter></QueryClientProvider>);
    const link = await screen.findByRole("link", { name: "Da ordinare 0" });
    expect(link).toHaveAttribute("href", "/azienda/magazzino?ordine=c1&stato=da_ordinare&rapido=all");
    expect(screen.getByRole("link", { name: "In ritardo 0" })).toHaveAttribute("href", "/azienda/magazzino?ordine=c1&stato=all&rapido=overdue");
    expect(screen.queryByRole("button", { name: "Marginalità" })).toBeNull();
    expect(elenco()).toHaveLength(2);
    expect(elenco().every(l => l.filtri.includes("eq order_id c1"))).toBe(true);
    expect(elenco()[0].filtri).toContain("eq status da_ordinare");
    expect(elenco()[1].filtri.some(f => f.includes("work_start_date.lt."))).toBe(true);
  });

  it("rimuove un solo filtro e mantiene la commessa", () => {
    const azzera = vi.fn(), commessa = vi.fn(), stato = vi.fn();
    render(<FiltriInUso azzera={azzera} filtri={[["C1", commessa], false, ["Ordinato", stato]]} />);
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi Ordinato" }));
    expect(stato).toHaveBeenCalledOnce();
    expect(commessa).not.toHaveBeenCalled();
    expect(azzera).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    expect(azzera).toHaveBeenCalledOnce();
  });

  it("elenco e lista della spesa leggono lo stato vero, mai quello scritto sulla riga", async () => {
    apri();
    await waitFor(() => expect(elenco().at(-1)?.filtri).toContain(REGOLA_APERTE));
    expect(merce().some((l) => !l.conta && l.filtri.some((f) => f.startsWith("in status")))).toBe(true);
    expect(m.letture.filter((l) => l.fonte === "order_items")).toEqual([]);
  });

  it("filtra colonne della riga e ordina per colonne chieste: altrimenti il server risponde errore", async () => {
    m.magazzini = [{ id: "m1" }, { id: "m2" }];
    const { result } = apri();
    act(() => result.current.setWarehouseFilter("m2"));
    for (const filtro of ["urgent", "overdue", "thisWeek", "nextWeek", "active"] as const) {
      act(() => result.current.setQuickFilter(filtro));
      await waitFor(() => expect(elenco().at(-1)?.filtri.length).toBeGreaterThan(1));
    }
    const filtri = merce().flatMap((l) => l.filtri);
    expect(filtri.filter((f) => /^\w+ (not )?order\.|referencedTable/.test(f))).toEqual([]);
    for (const l of merce()) {
      const chieste = l.colonne.split(",").map((c) => c.trim());
      expect(chieste).toContain("order:commessa");
      expect(l.ordini).toEqual(["created_at", "id"]);
      expect(chieste).toEqual(expect.arrayContaining(l.ordini));
    }
  });

  it("con un magazzino solo mostra tutto: sulla commessa può non essere scritto", async () => {
    const { result } = apri();
    await waitFor(() => expect(elenco().length).toBeGreaterThan(0));
    expect(result.current.warehouseFilter).toBe("m1");
    expect(merce().flatMap((l) => l.filtri).filter((f) => f.includes("destination_warehouse_id"))).toEqual([]);
  });

  it("chi è assegnato a uno solo di più magazzini vede la merce del suo, non quella di tutti", async () => {
    m.altriDepositi = true;
    const { result } = apri();
    await waitFor(() => expect(elenco().length).toBeGreaterThan(0));
    expect(result.current.warehouseFilter).toBe("m1");
    expect(merce().length).toBeGreaterThan(1);
    for (const l of merce().filter((x) => x.filtri.length > 0)) expect(l.filtri).toContain("eq destination_warehouse_id m1");
  });

  it("chi non è assegnato a nessun magazzino parte da «Tutti»", async () => {
    m.senzaAssegnazioni = true;
    const { result } = apri();
    await waitFor(() => expect(elenco().length).toBeGreaterThan(0));
    expect(result.current.warehouseFilter).toBeNull();
    expect(merce().flatMap((l) => l.filtri).filter((f) => f.includes("destination_warehouse_id"))).toEqual([]);
  });

  it("con più magazzini quello scelto vale per elenco e lista della spesa, letto dalla commessa", async () => {
    m.magazzini = [{ id: "m1" }, { id: "m2" }];
    const { result } = apri();
    await waitFor(() => expect(elenco().at(-1)?.filtri).toContain(REGOLA_APERTE));
    m.letture.length = 0;
    act(() => result.current.setWarehouseFilter("m2"));
    await waitFor(() => expect(merce()).toHaveLength(2));
    for (const l of merce()) expect(l.filtri).toContain("eq destination_warehouse_id m2");
  });

  it("la merce già in cantiere non è urgente né in ritardo", async () => {
    const { result } = apri();
    for (const filtro of ["urgent", "overdue"] as const) {
      act(() => result.current.setQuickFilter(filtro));
      await waitFor(() => expect(elenco().at(-1)?.filtri).toContain('not status in ("in_magazzino","in_cantiere","installato")'));
      m.letture.length = 0;
    }
  });

  it("se ordini e bolle dicono altro, non finge di aver cambiato lo stato", async () => {
    m.merce = [{ id: "r1", status: "in_magazzino", order: { id: "o" } }, { id: "r2", status: "installato", order: { id: "o" } }];
    const { result } = apri();
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    await act(async () => { result.current.handleStatusChange("r1", "da_ordinare"); });
    await waitFor(() => expect(m.avvisi).toEqual(["info: L'articolo resta «In magazzino»"]));
    await act(async () => { result.current.handleStatusChange("r2", "installato"); });
    await waitFor(() => expect(m.avvisi.at(-1)).toBe("success: Stato aggiornato"));
  });
});
