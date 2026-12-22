import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useF24 } from "@/hooks/useF24";

/** Due permessi diversi nel database: `fisco_puo_scrivere` per il registro, `fiscalita_verifica_scrittura` per i mesi. */
const s = vi.hoisted(() => ({ permessi: {} as Record<string, boolean>, scrive: true }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => s.permessi }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = { then: (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r) };
  for (const m of ["select", "eq", "is", "order", "range", "limit"]) q[m] = () => q;
  return { supabase: { from: () => q, rpc: async () => ({ data: s.scrive, error: null as null }) } };
});

async function leggi() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useF24(2026), { wrapper });
  await waitFor(() => expect(client.getQueryData(["contabilita-puo-scrivere", "demo"])).toBe(s.scrive));
  await waitFor(() => expect(result.current.canEdit).toBe(s.scrive && !s.permessi.solaLettura));
  return { registro: result.current.canEdit, mesi: result.current.canCloseMonth };
}

it.each([
  ["titolare", { isAdmin: true }, true, { registro: true, mesi: true }],
  ["studio con delega operativa", { isAdmin: false }, true, { registro: true, mesi: false }],
  ["studio in sola lettura", { isAdmin: false }, false, { registro: false, mesi: false }],
  ["titolare in sola lettura", { isAdmin: true, solaLettura: true }, true, { registro: false, mesi: false }],
])("%s", async (_chi, permessi, scrive, atteso) => {
  s.permessi = permessi; s.scrive = scrive;
  expect(await leggi()).toEqual(atteso);
});
