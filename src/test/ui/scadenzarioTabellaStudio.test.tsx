import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
import ScadenzarioTable from "@/components/scadenzario/ScadenzarioTable";
import { puoModificareCosti } from "@/lib/permessi/modificaSegueVisibilita";
import type { Scadenza } from "@/hooks/useScadenzario";

const riga = (id: string, extra = {}) => ({ id, company_id: "demo", description: id, direction: "uscita", tipo: "pagamento_fornitore", status: "da_pagare", amount: 100, paid_amount: 0, due_date: "2026-12-20", notes: null, ...extra }) as unknown as Scadenza;
const disegna = (solaLettura: boolean) => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
  <ScadenzarioTable scadenze={[riga("a-mano"), riga("dal-costo", { auto_source: "fonte_costo", cost_id: "c1" })]} solaLettura={solaLettura}
    onMarkPaid={vi.fn()} onCancel={vi.fn()} contiDocumenti={{ data: [], isFetching: false, isError: false, refetch: vi.fn() }} />
</QueryClientProvider></MemoryRouter>);
afterEach(cleanup);

it("in consultazione non si paga, ma la fonte si apre", () => {
  disegna(true);
  expect(screen.queryAllByRole("button", { name: /^(Paga|Incassa)$/ })).toHaveLength(0);
  expect(screen.getAllByRole("button", { name: /Apri fonte/ }).length).toBeGreaterThan(0);
});
it("per l'azienda non cambia niente", () => {
  disegna(false);
  expect(screen.getAllByRole("button", { name: /^(Paga|Incassa)$/ }).length).toBeGreaterThan(0);
});
it("i costi: lo studio legge, l'azienda e il suo staff scrivono come prima", () => {
  const base = { isAdmin: false, canViewCosts: true, solaLettura: false };
  expect(puoModificareCosti({ ...base, studioDelegato: true })).toBe(false);
  // Con la delega operativa il database glieli lascia scrivere (20300115091000).
  expect(puoModificareCosti({ ...base, studioDelegato: true, studioOperativo: true })).toBe(true);
  expect(puoModificareCosti(base)).toBe(true);
  expect(puoModificareCosti({ ...base, isAdmin: true, canViewCosts: false })).toBe(true);
});
