/**
 * Programmazione: una fase con una data e una persona sopra si propone nella giornata, anche se la commessa
 * non ha date sue né un incarico generale (29/12/2026). Il gancio è quello vero, sopra un PostgREST in memoria.
 */
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/AuthContext", () => {
  const auth = { user: { id: "admin" }, effectiveCompany: { id: "azienda" }, role: "company_admin" };
  return { useAuth: () => auth };
});
vi.mock("@/hooks/usePermissions", () => {
  const permessi = { canViewOrders: true, canEditOrders: true, canViewCustomers: true, isLoading: false, loadError: null as Error | null, solaLettura: false };
  return { usePermissions: () => permessi };
});
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/helpers/postgrestFinto")).postgrestFinto.client }));

import { postgrestFinto as db } from "@/test/helpers/postgrestFinto";
import { useBozzaGiornata, useProposteGiorni } from "@/hooks/useProgrammazioneGiornata";

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  db.azzera();
  db.tabelle = {
    orders: [{ id: "bagno", company_id: "azienda", deleted_at: null, order_code: "C-77", status: "confermato", current_status_id: null, fulfillment_status: "not_started", client_name: "Bagno", work_start_date: null, work_end_date: null }],
    order_work_phases: [{ id: "demolizioni", company_id: "azienda", order_id: "bagno", status: "in_corso", start_date: "2027-01-11", end_date: "2027-01-13" }],
    order_employees: [{ id: "r1", phase_id: "demolizioni", employee_id: "dip" }],
    hr_profili: [{ id: "operaio", company_id: "azienda", employee_id: "dip" }],
  };
  db.funzioni = {
    programmazione_modalita: { attiva: false },
    programmazione_leggi: (x: Record<string, unknown>) => ({ giorno: x.p_giorno, esiste: false, versione: 0, stato: "bozza", completa: true, interventi: [] as unknown[], utenti: {}, pubblicata_at: null as string | null, modificata_dopo: false }),
    manodopera_oggi: [{ profilo_id: "operaio", nome: "Sim", cognome: "Operaio", colore_avatar: null as string | null, mansione: "Muratore", squadra_id: null as string | null, previsto_id: null as string | null, stato: "non_timbrato", assenza: null as string | null }],
  };
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => { cleanup(); client.clear(); });

async function apri(giorno: string) {
  const hook = renderHook(() => useBozzaGiornata(giorno), { wrapper });
  await waitFor(() => expect(hook.result.current.caricamento).toBe(false), { timeout: 5000 });
  return hook;
}

describe("fasi con data e persona", () => {
  it("nel giorno della fase il cantiere è proposto, con quella persona", async () => {
    const hook = await apri("2027-01-12");
    await waitFor(() => expect(hook.result.current.giornata?.interventi.map((i) => [i.orderId, i.persone])).toEqual([["bagno", ["operaio"]]]));
  });

  it("fuori dalle date della fase non si propone", async () => {
    const hook = await apri("2027-01-14");
    expect(hook.result.current.giornata?.interventi).toEqual([]);
  });

  it("il conteggio dei giorni da preparare lo comprende", async () => {
    const hook = renderHook(() => useProposteGiorni("azienda", "2027-01-10", "2027-01-14"), { wrapper });
    await waitFor(() => expect(hook.result.current.data).toBeDefined());
    expect(Object.entries(hook.result.current.data!).filter(([, v]) => v.n).map(([g]) => g)).toEqual(["2027-01-11", "2027-01-12", "2027-01-13"]);
  });
});
