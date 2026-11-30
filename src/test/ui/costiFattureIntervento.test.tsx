import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const state = vi.hoisted(() => ({ filters: [] as unknown[][], storno: false, condivisa: true }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (table: string) => {
  let filter = '';
  const q = { select: () => q, eq: (k: string, v: unknown) => { state.filters.push([table, k, v]); return q; }, in: (k: string) => { filter = k; return q; }, order: () => q, range: () => Promise.resolve(result()), then: (resolve: (v: unknown) => void) => Promise.resolve(result()).then(resolve) };
  function result() {
    if (table === 'purchase_orders') return { data: [{ id: 'oda' }], error: null as null };
    if (table === 'note_credito_storni') return { data: state.storno ? [{ id: 'storno', nota_id: 'nc', fattura_id: 'f', imponibile: 15 }] : [], error: null as null };
    if (table === 'fattura_ricevuta_ordini') return { data: filter === 'purchase_order_id' ? [{ fattura_id: 'f' }] : state.condivisa ? [{ fattura_id: 'f', purchase_order_id: 'oda', importo: 30 }, { fattura_id: 'f', purchase_order_id: 'altro', importo: 70 }] : [{ fattura_id: 'f', purchase_order_id: 'oda', importo: 100 }], error: null as null };
    if (table === 'fatture_ricevute' && filter === 'id') return { data: [{ id: 'nc', purchase_order_id: null as null, imponibile_totale: 15, tipo_documento: 'TD04', stato: 'contabilizzata', company_cost_id: null as null }], error: null as null };
    return { data: [{ id: 'f', purchase_order_id: 'oda', imponibile_totale: 100, tipo_documento: 'TD01', stato: 'contabilizzata', company_cost_id: 'costo' }], error: null as null };
  }
  return q;
} } }));
import { CostiFattureIntervento } from '@/components/tickets/CostiFattureIntervento';
afterEach(() => { cleanup(); state.filters.length = 0; state.storno = false; state.condivisa = true; });
it('legge solo gli ordini del ticket e mostra la quota contabilizzata senza duplicare', async () => {
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<QueryClientProvider client={client}><CostiFattureIntervento companyId="azienda" ticketId="ticket" /></QueryClientProvider>);
 expect(await screen.findByText(/30,00/)).toBeVisible();
 expect(state.filters).toContainEqual(['purchase_orders', 'company_id', 'azienda']);
 expect(state.filters).toContainEqual(['purchase_orders', 'ticket_id', 'ticket']);
});
it('sottrae lo storno parziale quando la fattura è interamente dell’intervento', async () => {
 state.storno = true; state.condivisa = false;
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<QueryClientProvider client={client}><CostiFattureIntervento companyId="azienda" ticketId="ticket" /></QueryClientProvider>);
 expect(await screen.findByText(/85,00/)).toBeVisible();
});
it('non mostra un totale non riconciliato se una nota è collegata mediante storno', async () => {
 state.storno = true;
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<QueryClientProvider client={client}><CostiFattureIntervento companyId="azienda" ticketId="ticket" /></QueryClientProvider>);
 expect(await screen.findByRole('alert')).toHaveTextContent('storni collegati');
 expect(screen.queryByText(/30,00/)).not.toBeInTheDocument();
 expect(state.filters).toContainEqual(['note_credito_storni', 'company_id', 'azienda']);
});
