import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

type Riga = Record<string, unknown>;
const m = vi.hoisted(() => ({
  tabelle: {} as Record<string, Record<string, unknown>[]>,
  errori: {} as Record<string, string>,
  isAdmin: false,
  viewAsUserId: null as string | null,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "io" }, role: "company_staff", viewAsUserId: m.viewAsUserId }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: m.isAdmin, isLoading: false }) }));
// Le tabelle finte applicano davvero i filtri: la prova riguarda cosa arriva, non come si chiede.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      const filtri: [string, unknown][] = [];
      const q = {
        select: () => q,
        order: () => q,
        eq: (campo: string, valore: unknown) => { filtri.push([campo, valore]); return q; },
        then: (ok: (r: { data: Riga[] | null; error: Error | null }) => unknown, ko?: (e: unknown) => unknown) =>
          Promise.resolve(m.errori[tabella]
            ? { data: null, error: new Error(m.errori[tabella]) }
            : { data: (m.tabelle[tabella] ?? []).filter((r) => filtri.every(([c, v]) => r[c] === v)), error: null },
          ).then(ok, ko),
      };
      return q;
    },
  },
}));

import { useWarehouses } from "@/hooks/useWarehouses";

const deposito = (id: string, extra: Riga = {}): Riga => ({ id, company_id: "azienda", name: id, is_active: true, is_default: false, position: 0, ...extra });
const legame = (warehouse_id: string, extra: Riga = {}): Riga => ({ warehouse_id, user_id: "io", active: true, ...extra });

async function leggi(onlyActive = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const h = renderHook(() => useWarehouses(onlyActive), { wrapper });
  await waitFor(() => expect(h.result.current.isFetched).toBe(true));
  return h.result.current;
}
const nomi = (r: { warehouses: { id: string }[] }) => r.warehouses.map((w) => w.id);

beforeEach(() => {
  m.isAdmin = false;
  m.viewAsUserId = null;
  m.errori = {};
  m.tabelle = {
    warehouses: [
      deposito("centrale", { is_default: true }), deposito("nord"), deposito("chiuso", { is_active: false }),
      deposito("altrui", { company_id: "altra" }),
    ],
    warehouse_assignments: [],
  };
});
afterEach(cleanup);

describe("useWarehouses: la stessa regola del server", () => {
  it("chi amministra li ha tutti, anche se risulta assegnato a uno solo", async () => {
    m.isAdmin = true;
    m.tabelle.warehouse_assignments = [legame("nord")];
    const attivi = await leggi();
    expect(nomi(attivi)).toEqual(["centrale", "nord"]);
    expect(attivi.senzaAssegnazioni).toBe(false);
    expect(nomi(await leggi(false))).toEqual(["centrale", "nord", "chiuso"]);
  });

  it("chi è assegnato a uno ha solo quello", async () => {
    m.tabelle.warehouse_assignments = [legame("nord")];
    const r = await leggi();
    expect(nomi(r)).toEqual(["nord"]);
    expect(r.defaultWarehouse?.id).toBe("nord");
    expect(r.senzaAssegnazioni).toBe(false);
    expect(r.altriDepositi).toBe(true);
  });

  it("chi non è assegnato a nessuno li ha tutti", async () => {
    const r = await leggi();
    expect(nomi(r)).toEqual(["centrale", "nord"]);
    expect(r.defaultWarehouse?.id).toBe("centrale");
    expect(r.senzaAssegnazioni).toBe(true);
    expect(r.altriDepositi).toBe(false);
    expect(nomi(await leggi(false))).toEqual(["centrale", "nord", "chiuso"]);
  });

  it("chi è assegnato solo a un deposito disattivato non si ritrova con gli altri", async () => {
    m.tabelle.warehouse_assignments = [legame("chiuso")];
    const r = await leggi();
    expect(nomi(r)).toEqual([]);
    expect(r.error).toBeNull();
    expect(r.senzaAssegnazioni).toBe(false);
    expect(nomi(await leggi(false))).toEqual(["chiuso"]);
  });

  it("chi è assegnato all'unico deposito attivo dell'azienda non ne ha altri fuori dai suoi", async () => {
    m.tabelle.warehouses = [deposito("centrale"), deposito("chiuso", { is_active: false })];
    m.tabelle.warehouse_assignments = [legame("centrale")];
    const r = await leggi();
    expect(nomi(r)).toEqual(["centrale"]);
    expect(r.altriDepositi).toBe(false);
  });

  it("non contano le assegnazioni spente, quelle di un collega e quelle in un'altra azienda", async () => {
    m.tabelle.warehouse_assignments = [
      legame("nord", { active: false }), legame("nord", { user_id: "collega" }), legame("altrui"),
    ];
    expect(nomi(await leggi())).toEqual(["centrale", "nord"]);
  });

  it("se le assegnazioni non si leggono è un errore, non «tutti i depositi»", async () => {
    m.errori = { warehouse_assignments: "rete" };
    const r = await leggi();
    expect(nomi(r)).toEqual([]);
    expect(r.error?.message).toBe("rete");
  });

  it("in «Visualizza come» valgono le assegnazioni della persona guardata", async () => {
    m.viewAsUserId = "collega";
    m.tabelle.warehouse_assignments = [legame("nord", { user_id: "collega" })];
    expect(nomi(await leggi())).toEqual(["nord"]);
  });
});
