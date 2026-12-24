// «Registra Installazione» dalla scheda del Magazzino: scrive lo stesso stato che si sceglie dal menu, e se la riga lo
// rifiuta non lascia una posa registrata a metà. Prima la posa non si vedeva in nessun elenco (23/12/2026).
import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { useInstallation } from "@/hooks/warehouse/useInstallation";

const m = vi.hoisted(() => ({ passi: [] as string[], rifiuto: null as unknown, avvisi: [] as string[] }));
vi.mock("sonner", () => ({ toast: { success: (t: string) => m.avvisi.push(t), error: (t: string) => m.avvisi.push(t) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: { id: "u" } } }) },
  from: (tabella: string) => {
    let esito: unknown = { data: tabella === "order_items" ? { order_id: "o" } : { id: "posa-1" }, error: null as unknown };
    const q: Record<string, unknown> = {};
    const scrive = (come: string) => (dati?: unknown) => { m.passi.push(`${come} ${tabella} ${JSON.stringify(dati ?? "")}`); if (come === "update" && m.rifiuto) esito = { data: null as unknown, error: m.rifiuto }; return q; };
    return Object.assign(q, { select: () => q, eq: () => q, single: () => q, insert: scrive("insert"), update: scrive("update"), delete: scrive("delete"),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(esito).then(ok) });
  },
} }));
beforeEach(() => { m.passi.length = 0; m.avvisi.length = 0; m.rifiuto = null; });
const registra = async () => {
  const client = new QueryClient();
  const rilette = vi.spyOn(client, "invalidateQueries");
  const { result } = renderHook(() => useInstallation(), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await act(async () => { await result.current.recordInstallation({ order_item_id: "riga" }).catch((): void => undefined); });
  return rilette;
};

it("la riga diventa «Installato» e gli elenchi si rileggono", async () => {
  const rilette = await registra();
  expect(m.passi.find((p) => p.startsWith("update order_items"))).toContain('"status":"installato"');
  expect(m.passi.some((p) => p.startsWith("insert order_item_timeline"))).toBe(true);
  expect(rilette).toHaveBeenCalled();
});

it("se la riga la rifiuta toglie la posa appena scritta e dice perché", async () => {
  m.rifiuto = { message: "Giacenza insufficiente: 2 disponibili.", code: "P0001" };
  await registra();
  expect(m.passi.map((p) => p.split(" ").slice(0, 2).join(" "))).toEqual(["insert installations", "update order_items", "delete installations"]);
  expect(m.avvisi).toEqual(["Giacenza insufficiente: 2 disponibili."]);
});
