import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import * as depositoManuale from "@/lib/primaNota/richiestaManualeInSospeso";
import { conservaRichiesta, leggiRichiestaInSospeso } from "@/lib/primaNota/richiestaManualeInSospeso";

const m = vi.hoisted(() => ({ listener: null as null | ((event: AuthChangeEvent, session: Session | null) => void) }));
vi.mock("@/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/velocity/sentry", () => ({ captureVelocityError: vi.fn(), setSentryUserContext: vi.fn() }));
vi.mock("@/lib/utils/edgeWarmup", () => ({ warmupCriticalEdgeFunctions: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: {
    onAuthStateChange: (listener: typeof m.listener) => { m.listener = listener; return { data: { subscription: { unsubscribe: vi.fn() } } }; },
    getSession: () => new Promise(() => {}), setSession: () => new Promise(() => {}), signOut: async () => ({ error: null as null }),
  },
  functions: { invoke: async () => ({ data: {}, error: null as null }) },
  rpc: async () => ({ data: null as null, error: null as null }),
  from: (table: string) => {
    const result = { data: table === "profiles" ? { id: "user", company_id: "company", company: { id: "company", name: "Azienda" } }
      : table === "user_roles" ? [{ role: "company_staff" }] : [] as unknown[], error: null as null };
    const q: Record<string, unknown> = {};
    for (const method of ["select", "eq", "neq", "in", "is", "or", "order", "limit", "abortSignal"]) q[method] = () => q;
    q.maybeSingle = async () => result;
    q.then = (resolve: (v: typeof result) => unknown) => Promise.resolve(result).then(resolve);
    return q;
  },
  channel: () => { const q = { on: () => q, subscribe: () => q }; return q; }, removeChannel: vi.fn(),
} }));
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import NewEntryDialog from "@/components/prima-nota/NewEntryDialog";

const session = { access_token: "token-sintetico", refresh_token: "refresh-sintetico", user: { id: "user", email: "persona@example.test" } } as Session;
const richiesta = { companyId: "company", id: "297363e1-84a8-4571-92d4-810aa91dcfab", dati: {
  direction: "uscita" as const, amount: 40, entry_date: "2026-12-01", category: "altro", description: "Richiesta sintetica",
}, impronta: "hash", conferma: false };
function Probe() { const auth = useAuth(); return <output>{auth.isLoading ? "verifica" : auth.user ? "autenticato" : "uscito"}</output>; }
function View({ dialog }: { dialog: boolean }) {
  return <><Probe />{dialog && <NewEntryDialog open={false} onOpenChange={vi.fn()} onConfirm={vi.fn()} isPending={false} />}</>;
}
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (dialog: boolean) => <MemoryRouter initialEntries={["/azienda"]}><QueryClientProvider client={client}>
    <AuthProvider><View dialog={dialog} /></AuthProvider>
  </QueryClientProvider></MemoryRouter>;
  const rendered = render(view(false));
  return { client, show: (dialog: boolean) => rendered.rerender(view(dialog)) };
}
async function advance() { await act(async () => { await vi.advanceTimersByTimeAsync(0); }); }
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); sessionStorage.clear(); m.listener = null; });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); sessionStorage.clear(); });

it("SIGNED_OUT pulisce subito la richiesta prima della cache anche dopo smontaggio del dialogo", async () => {
  const view = setup();
  act(() => { m.listener?.("INITIAL_SESSION", session); }); await advance();
  expect(screen.getByText("autenticato")).toBeTruthy();
  conservaRichiesta("user", richiesta); view.show(true); await advance(); view.show(false);
  expect(leggiRichiestaInSospeso("user", "company")).not.toBeNull();
  const clear = vi.spyOn(view.client, "clear");
  clear.mockImplementation(() => { expect(leggiRichiestaInSospeso("user", "company")).toBeNull(); });
  act(() => { m.listener?.("SIGNED_OUT", null); });
  expect(clear).toHaveBeenCalled();
  expect(leggiRichiestaInSospeso("user", "company")).toBeNull();
  await advance(); expect(screen.getByText("uscito")).toBeTruthy();
});

it("un cambio identità elimina solo il deposito precedente prima di esporre la nuova sessione", async () => {
  setup(); act(() => { m.listener?.("INITIAL_SESSION", session); }); await advance();
  conservaRichiesta("user", richiesta); conservaRichiesta("secondo", richiesta);
  act(() => { m.listener?.("SIGNED_IN", { ...session, user: { ...session.user, id: "secondo" } }); });
  expect(leggiRichiestaInSospeso("user", "company")).toBeNull();
  expect(leggiRichiestaInSospeso("secondo", "company")).not.toBeNull();
  await advance();
});


it("un errore del nuovo cleanup non impedisce il logout", async () => {
  const view = setup(); act(() => { m.listener?.("INITIAL_SESSION", session); }); await advance();
  vi.spyOn(depositoManuale, "pulisciAltriAttori").mockImplementation(() => { throw new Error("Spazio bloccato"); });
  const clear = vi.spyOn(view.client, "clear");
  act(() => { m.listener?.("SIGNED_OUT", null); });
  expect(clear).toHaveBeenCalled(); await advance(); expect(screen.getByText("uscito")).toBeTruthy();
});
