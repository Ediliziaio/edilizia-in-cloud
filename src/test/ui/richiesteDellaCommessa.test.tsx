import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Ogni lettura fatta al database: tabella e filtri. */
const m = vi.hoisted(() => ({
  letture: [] as { tabella: string; filtri: Record<string, unknown> }[],
  righe: {} as Record<string, Record<string, unknown>[]>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const filtri: Record<string, unknown> = {};
  const q = {
    select: () => q, order: () => q, range: () => q, abortSignal: () => q,
    eq: (c: string, v: unknown) => { filtri[c] = v; return q; },
    in: (c: string, v: unknown) => { filtri[c] = v; return q; },
    then: (ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown) => {
      m.letture.push({ tabella, filtri });
      const passa = (r: Record<string, unknown>) => Object.entries(filtri).every(([c, v]) => c === "company_id" || (Array.isArray(v) ? v.includes(r[c]) : r[c] === v));
      return Promise.resolve({ data: (m.righe[tabella] ?? []).filter(passa), error: null }).then(ok, ko);
    },
  };
  return q;
} } }));
import { useSupplierRfqs } from "@/hooks/useSupplierRfqs";

const monta = (commesse?: string[]) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useSupplierRfqs(commesse), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
};
const letture = (tabella: string) => m.letture.filter((l) => l.tabella === tabella).map((l) => l.filtri);

beforeEach(() => {
  m.letture = [];
  m.righe = {
    supplier_rfqs: [{ id: "r1", order_id: "c1" }, { id: "r2", order_id: "c1" }, { id: "altra", order_id: "c9" }],
    supplier_rfq_suppliers: [
      { id: "f1", rfq_id: "r1", supplier_id: "s1", status: "risposta", trasporto_tipo: "incluso", validita_offerta: null, aggancio_da_confermare: false },
      { id: "f2", rfq_id: "r1", supplier_id: "s2", status: "inviata", inviata_at: "2026-12-20T08:00:00Z" },
      { id: "f9", rfq_id: "altra", supplier_id: "s1", status: "risposta" },
    ],
    supplier_rfq_items: [{ id: "v1", rfq_id: "r1" }, { id: "v9", rfq_id: "altra" }],
    supplier_rfq_quotes: [
      { id: "q1", rfq_supplier_id: "f1", prezzo_unitario: 0.79, sconto_percentuale: 0, disponibile: true, supplier_rfq_items: { quantita: 1250 } },
      { id: "q9", rfq_supplier_id: "f9", prezzo_unitario: 5, sconto_percentuale: 0, disponibile: true, supplier_rfq_items: { quantita: 10 } },
    ],
  };
});
afterEach(cleanup);

it("dentro la commessa si leggono solo le sue richieste, e i prezzi di chi ha risposto", async () => {
  const { result } = monta(["c1"]);
  await waitFor(() => expect(result.current.contatori.r1).toBeDefined());
  expect(result.current.rfqs.map((r) => r.id)).toEqual(["r1", "r2"]);
  expect(result.current.contatori.r1).toMatchObject({ invitati: 2, risposte: 1, inAttesa: 1, totali: { s1: 987.5 } });
  expect(result.current.contatori.altra).toBeUndefined();
  expect(letture("supplier_rfqs")).toEqual([{ company_id: "az", order_id: ["c1"] }]);
  expect(letture("supplier_rfq_suppliers")).toEqual([{ company_id: "az", rfq_id: ["r1", "r2"] }]);
  expect(letture("supplier_rfq_items")).toEqual([{ company_id: "az", rfq_id: ["r1", "r2"] }]);
  expect(letture("supplier_rfq_quotes")).toEqual([{ company_id: "az", rfq_supplier_id: ["f1"] }]);
});

it("senza richieste non si chiede altro, e l'elenco generale legge come prima", async () => {
  const vuota = monta(["c0"]);
  await waitFor(() => expect(vuota.result.current.isLoading).toBe(false));
  expect(m.letture.map((l) => l.tabella)).toEqual(["supplier_rfqs"]);

  m.letture = [];
  const tutte = monta();
  await waitFor(() => expect(tutte.result.current.contatori.altra).toBeDefined());
  expect(tutte.result.current.rfqs).toHaveLength(3);
  expect(m.letture.every((l) => Object.keys(l.filtri).join() === "company_id")).toBe(true);
});
