import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const m = vi.hoisted(() => ({ warehouses: [] as { id: string }[], senzaAssegnazioni: false }));
vi.mock("@/hooks/useWarehouses", () => ({ useWarehouses: () => ({ warehouses: m.warehouses, senzaAssegnazioni: m.senzaAssegnazioni }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "io" } }) }));
// Qui interessa solo da quale magazzino parte la pagina: le letture restano in attesa.
vi.mock("@/integrations/supabase/client", () => {
  const q: unknown = new Proxy(() => q, { get: (_t, nome) => (nome === "then" ? () => {} : q), apply: () => q });
  return { supabase: { from: () => q, rpc: () => q, channel: () => q, removeChannel: () => {} } };
});

import { useWarehouseData } from "@/hooks/useWarehouseData";

function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>
  );
  return renderHook(() => useWarehouseData(), { wrapper }).result;
}
beforeEach(() => { m.warehouses = [{ id: "unico" }]; m.senzaAssegnazioni = false; });
afterEach(cleanup);

describe("Magazzino: da quale deposito parte la pagina", () => {
  it("chi è assegnato a un solo deposito parte da quello", () => {
    expect(apri().current.warehouseFilter).toBe("unico");
  });
  it("chi non è assegnato a nessuno parte da «Tutti», e può comunque sceglierlo", () => {
    m.senzaAssegnazioni = true;
    const pagina = apri();
    expect(pagina.current.warehouseFilter).toBeNull();
    act(() => pagina.current.setWarehouseFilter("unico"));
    expect(pagina.current.warehouseFilter).toBe("unico");
  });
});
