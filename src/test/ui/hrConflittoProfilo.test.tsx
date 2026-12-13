import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useUpdateHrProfilo } from "@/hooks/useOrganigramma";

const calls = vi.hoisted(() => ({eq: vi.fn(), update: vi.fn()}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => ({
    update(data: unknown) { calls.update(data); return this; },
    eq(field: string, value: string) { calls.eq(field, value); return this; },
    select() { return this; },
    maybeSingle: async () => ({ data: null as null, error: null as null }),
  }),
} }));

it("una modifica superata conserva azienda, identità e versione e non restituisce successo", async () => {
  const client = new QueryClient();
  const {result} = renderHook(useUpdateHrProfilo, {wrapper: ({children}) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>});
  await expect(result.current.mutateAsync({
    id:"profilo",company_id:"altra",user_id:"utente",employee_id:"altro",updated_at:"versione",nome:"Nome",
  })).rejects.toThrow(/profilo è cambiato/);
  expect(calls.eq.mock.calls).toEqual([["id","profilo"],["company_id","azienda"],["updated_at","versione"]]);
  expect(calls.update).toHaveBeenCalledWith({nome:"Nome",updated_at:expect.any(String)});
  client.clear();
});
