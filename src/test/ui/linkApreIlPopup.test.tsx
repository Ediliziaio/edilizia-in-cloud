/**
 * La pagina del singolo preventivo non c'è più (25/12/2026, richiesta del titolare): ogni vecchio indirizzo
 * `/azienda/marketing/preventivi/:id` apre l'elenco con il popup di quel preventivo.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";

const Q1 = "11111111-1111-4111-8111-111111111111", FV = "22222222-2222-4222-8222-222222222222", COPIA = "33333333-3333-4333-8333-333333333333";
const finti = vi.hoisted(() => ({ nulla: (): null => null, righe: {} as Record<string, Array<Record<string, unknown>>>, letture: 0 }));
vi.mock("@/integrations/supabase/client", () => {
  const costruttore = (tabella: string) => {
    const filtri: Array<(r: Record<string, unknown>) => boolean> = [];
    let una = false;
    const b: Record<string, unknown> = {};
    for (const m of ["select", "neq", "or", "in", "not", "gte", "gt", "lte", "lt", "ilike", "order", "range", "limit", "filter", "returns"]) b[m] = () => b;
    b.eq = (c: string, v: unknown) => { filtri.push((r) => !(c in r) || r[c] === v); return b; };
    b.is = (c: string, v: unknown) => { filtri.push((r) => (r[c] ?? null) === v); return b; };
    b.like = (c: string, v: string) => { filtri.push((r) => String(r[c] ?? "").startsWith(v.replace("%", ""))); return b; };
    b.maybeSingle = b.single = () => { una = true; return b; };
    b.then = (ok: (v: unknown) => unknown) => {
      const righe = (finti.righe[tabella] ?? []).filter((r) => filtri.every((f) => f(r)));
      if (tabella === "quotes" && !una) finti.letture += 1;
      return Promise.resolve({ data: una ? righe[0] ?? null : righe, error: null, count: righe.length }).then(ok);
    };
    return b;
  };
  return { supabase: { from: (t: string) => costruttore(t), rpc: () => costruttore("rpc"), channel: () => ({ on: () => ({ subscribe: () => ({}) }) }), removeChannel: (): void => undefined } };
});
const utente = { role: "company_admin", user: { id: "u1" }, effectiveCompany: { id: "c1", name: "Azienda di prova" } };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => utente }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => new Proxy({}, { get: (_t, p) => (typeof p === "string" && p.startsWith("can") ? true : p === "onlyAssigned" ? false : undefined) }) }));
vi.mock("@/lib/moduli-vendita", async (vero) => ({ ...(await vero<typeof import("@/lib/moduli-vendita")>()), useModuliVendita: () => ({ moduli: [{ modulo: { slug: "fotovoltaico" }, isEnabled: true }] }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/components/marketing/preventivi/UnifiedFiltersSheet", async (vero) => ({ ...(await vero<object>()), UnifiedFiltersSheet: finti.nulla }));
vi.mock("@/components/marketing/preventivi/GraficiPreventivi", () => ({ GraficiPreventivi: finti.nulla }));
vi.mock("@/components/marketing/preventivi/SilvioPreventivi", () => ({ SilvioPreventivi: finti.nulla }));
vi.mock("@/components/marketing/preventivi/AnteprimaHub", () => ({
  AnteprimaHub: ({ r, apriInvio }: { r: { numero: string }; apriInvio?: boolean }) => <div role="dialog">Popup {r.numero}{apriInvio ? " con invio" : ""}</div>,
}));

import { toast } from "sonner";
import ApriPreventivo from "@/routes/company/ApriPreventivo";
import { UnifiedPreventiviList } from "@/components/marketing/preventivi/UnifiedPreventiviList";

const quote = { id: Q1, company_id: "c1", quote_number: "PRV-1", client_name: "Mario Rossi", status: "inviata", total: 100, source: null as string | null, deleted_at: null as string | null, created_at: "2026-12-01T08:00:00Z", updated_at: "2026-12-02T08:00:00Z" };
beforeEach(() => {
  vi.clearAllMocks();
  finti.letture = 0;
  finti.righe = { quotes: [quote] };
});
afterEach(cleanup);

const Dove = () => { const l = useLocation(); return <output>{l.pathname + l.search}</output>; };
const apri = (id: string, state?: unknown) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 300_000 } } })}>
    <MemoryRouter initialEntries={[{ pathname: `/azienda/marketing/preventivi/${id}`, state }]}>
      <TooltipProvider><Dove /><Routes>
        <Route path="/azienda/marketing/preventivi" element={<UnifiedPreventiviList />} />
        <Route path="/azienda/marketing/preventivi/:id" element={<ApriPreventivo />} />
      </Routes></TooltipProvider>
    </MemoryRouter>
  </QueryClientProvider>,
);

it("il vecchio indirizzo apre il popup sopra l'elenco, e l'indirizzo resta pulito", async () => {
  apri(Q1);
  expect(await screen.findByRole("dialog", {}, { timeout: 15000 })).toHaveTextContent(/^Popup PRV-1$/);
  await waitFor(() => expect(screen.getAllByRole("status", { hidden: true }).map((x) => x.textContent).join(" ")).not.toContain("apri="), { timeout: 15000 });
});

it("da un link «invia» la finestra d'invio è già aperta", async () => {
  apri(Q1, { apriInvioFirma: true });
  expect(await screen.findByRole("dialog", {}, { timeout: 15000 })).toHaveTextContent("Popup PRV-1 con invio");
});

it("la copia di firma apre il popup del preventivo vero", async () => {
  finti.righe = {
    quotes: [{ ...quote, id: COPIA, quote_number: "COPIA", source: `modulo:fv:${FV}` }],
    fv_progetti: [{ id: FV, company_id: "c1", numero: "FV-7", stato: "emesso", prezzo_vendita_iva_inclusa: 11000, created_at: quote.created_at, updated_at: quote.updated_at }],
  };
  apri(COPIA);
  expect(await screen.findByRole("dialog", {}, { timeout: 15000 })).toHaveTextContent("Popup FV-7");
});

it("un preventivo che l'elenco non conosce: si rilegge una volta, poi si dice che non c'è", async () => {
  finti.righe.quotes = [quote, { ...quote, id: COPIA, source: "modulo:tetti:44444444-4444-4444-8444-444444444444" }];
  apri(COPIA);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Preventivo non trovato", expect.anything()), { timeout: 20000 });
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(finti.letture).toBeGreaterThanOrEqual(2);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("nel cestino lo dice, senza aprire niente", async () => {
  finti.righe.quotes = [{ ...quote, deleted_at: "2026-12-03T08:00:00Z" }];
  apri(Q1);
  await waitFor(() => expect(toast.info).toHaveBeenCalledWith("Preventivo nel cestino", expect.anything()), { timeout: 20000 });
  expect(screen.queryByRole("dialog")).toBeNull();
});
