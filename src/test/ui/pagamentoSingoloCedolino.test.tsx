import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { TabCedolini } from "@/pages/azienda/personale/tabs/TabCedolini";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, userRoles: [] as string[] }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true, canViewScadenzario: true }) }));
vi.mock("@/hooks/usePaymentsAuthorization", () => ({ usePaymentsAuthorization: () => ({ spend: true }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s, intlCampo: () => "it-IT" }));
vi.mock("@/pages/azienda/personale/tabs/CaricaBustePagaDialog", () => ({ CaricaBustePagaDialog: (): null => null }));
vi.mock("@/components/shared/PrintPreviewModal", () => ({ PrintPreviewModal: (): null => null }));
vi.mock("@/components/scadenzario/MarkPaidDialog", () => ({
  default: ({ scadenza: s }: { scadenza: { id: string; amount: number; paid_amount: number } }) =>
    <p>{s.id} residuo {s.amount - s.paid_amount}</p>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc,
  from(table: string) {
    const rows = ["a","b"].map(id => ({
      id, employee_id: id, employee_name: "Mario Rossi", anno: 2026, mese: 4, netto: 1300,
      documento_id: "doc"+id, stato: "emesso", scadenza_id: "rata"+id,
    }));
    const data = table === "cedolini" ? rows : table === "hr_paghe_documenti" ? rows.map(r => ({
      ...r, id: r.documento_id, cedolino_id: r.id, tipo: "cedolino", per_dipendente: true,
    })) : [];
    const filtri: Record<string,string> = {};
    return {
      select() { return this; }, eq(k: string, v: string) { filtri[k]=v; return this; }, in() { return this; },
      is() { return this; }, order() { return this; }, range() { return this; },
      abortSignal() { return Promise.resolve({ data, error: null }); },
      maybeSingle() {
        const riga = table === "hr_cedolini" ? rows.find(r => r.id === filtri.id && r.employee_id === filtri.employee_id &&
          r.documento_id === filtri.documento_id) : filtri.auto_source === "stipendio_cedolino" ? {
            id: filtri.id, company_id: filtri.company_id, amount: 1300, paid_amount: 400, status: "parziale", direction: "uscita",
          } : null;
        return Promise.resolve({ data: riga, error: null });
      },
    };
  },
} }));
afterEach(cleanup);
it("apre solo la scadenza del secondo omonimo con acconto e attende la conferma", async () => {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<MemoryRouter><QueryClientProvider client={client}><TabCedolini annoIniziale="2026" meseIniziale="4" /></QueryClientProvider></MemoryRouter>);
  const azioni = await screen.findAllByText("Registra pagamento", {}, {timeout: 15000});
  expect(azioni).toHaveLength(2);
  fireEvent.click(azioni[1]);
  expect(await screen.findByText("ratab residuo 900", {}, {timeout: 15000})).toBeTruthy();
  expect(rpc).not.toHaveBeenCalled();
});
